"""Refresh the Android-owned upstream UI graph, preserving explicit adapters.

The desktop shell never overwrites Android App.tsx. Every existing copied module
is refreshed, followed by new source dependencies; mobile patches merge first.
"""
from pathlib import Path
import argparse, hashlib, io, json, os, re, subprocess, tarfile, tempfile, tomllib

PROJECT = Path(__file__).resolve().parents[1]
UPSTREAM = PROJECT.parent / 'references/cc-switch'
SOURCE, DEST = UPSTREAM / 'src', PROJECT / 'src/vendor'
OLD_BASE = 'aaf6ee963927ea0173e53ac00c1919840948ab22'
PINNED_VERSION = '4.0.55'
PINNED_COMMIT = '82082b4c32a037206b04cfa071ebbde67ec785dd'
CONFLICTS = []
ANDROID_MODULES = {'hooks/useSettings.ts', 'lib/api/index.ts', 'lib/query/index.ts',
                   'lib/updater.ts', 'lib/windowActivity.ts', 'native.ts', 'logTransport.ts'}
MOBILE_PATCHES = {'components/BrandIcons.tsx', 'components/JsonEditor.tsx',
    'components/providers/forms/CodexFormFields.tsx', 'components/ui/dropdown-menu.tsx',
    'components/ui/popover.tsx',
    'components/usage/UsageDashboard.tsx',
    'components/usage/UsageHero.tsx',
    'hooks/useUsageAutoRefresh.ts', 'icons/extracted/index.ts',
    'icons/extracted/metadata.ts', 'types/icon.ts'}

def git(*args, binary=False):
    result = subprocess.run(['git', '-c', 'safe.directory=' + UPSTREAM.as_posix(),
                             '-C', str(UPSTREAM), *args], capture_output=True, check=True)
    return result.stdout if binary else result.stdout.decode('utf-8').strip()

def verify_upstream():
    """Reject mixed, modified or unreviewed source inputs before any writes."""
    commit = git('rev-parse', 'HEAD')
    if commit != PINNED_COMMIT:
        raise RuntimeError(f'Expected CC Switch {PINNED_VERSION} at {PINNED_COMMIT}; found {commit}')
    if git('status', '--porcelain', '--untracked-files=all'):
        raise RuntimeError('Upstream checkout is modified or has untracked files; restore the pinned clean checkout before UI sync')
    package = json.loads((UPSTREAM / 'package.json').read_text(encoding='utf-8'))
    cargo = tomllib.loads((UPSTREAM / 'src-tauri/Cargo.toml').read_text(encoding='utf-8'))
    if package.get('version') != PINNED_VERSION or cargo.get('package', {}).get('version') != PINNED_VERSION:
        raise RuntimeError('Upstream package versions do not match the pinned UI source')
    manifest_path = PROJECT / 'native/upstream-manifest.json'
    if not manifest_path.is_file():
        raise RuntimeError('Native upstream manifest is missing; sync the matching native core before UI sync')
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    if manifest.get('version') != PINNED_VERSION or manifest.get('commit') != PINNED_COMMIT:
        raise RuntimeError('Native and UI upstream versions/commits differ; sync the pinned native core before UI sync')
    return PINNED_VERSION, commit

def adapt(name, text):
    text = text.replace('"@/', '"@/vendor/').replace("'@/", "'@/vendor/")
    for package in ('api/core', 'api/event', 'api/app', 'api/window', 'plugin-updater'):
        text = text.replace('@tauri-apps/' + package, '@/vendor/native')
    text = text.replace('@tauri-apps/plugin-log', '@/vendor/logTransport')
    if name == 'config/appConfig.tsx':
        text = re.sub(r'APP_IDS\.map\(\(app\) => \[app, [^\n]*\]\)',
                      'APP_IDS.map((app) => [app, app === "codex"])', text)
    if name == 'lib/platform.ts':
        text = re.sub(r'export const DRAG_REGION_ENABLED = [^;]*;',
                      'export const DRAG_REGION_ENABLED = false;', text)
    if name == 'types/usage.ts':
        text = text.replace('export interface RequestLog {', 'export interface RequestLog {\n  /** Android read-only compatibility parser identity. */\n  sessionId?: string;')
        text = text.replace('export interface SessionSyncResult {', 'export interface SessionSyncResult {\n  /** Android bounded SAF scan reports files skipped as incomplete. */\n  partialFiles?: number;')
    if name == 'components/providers/forms/shared/ReasoningLevelsPicker.tsx':
        text = text.replace('export function ReasoningLevelsPicker({', 'export function ReasoningLevelsPicker({\n  id,')
        text = text.replace('  options?: readonly string[];', '  id?: string;\n  options?: readonly string[];')
        text = text.replace('<button\n', '<button\n          id={id}\n', 1)
    if name == 'components/usage/UsageDateRangePicker.tsx':
        text = text.replace('className="w-auto', 'className="max-w-[calc(100vw-2rem)] w-auto')
    return text

def merge_mobile(name, local, before, after):
    if local == before or before == after:
        return after if local == before else local
    with tempfile.TemporaryDirectory(prefix='ccs-ui-merge-') as directory:
        paths = [Path(directory) / item for item in ('local', 'base', 'upstream')]
        for path, content in zip(paths, (local, before, after)):
            path.write_text(content, encoding='utf-8', newline='\n')
        merged = subprocess.run(['git', 'merge-file', '-p', *map(str, paths)], capture_output=True)
        if merged.returncode and name == 'components/providers/forms/CodexFormFields.tsx':
            # 4.0.49 moved the effort editor into the shared picker. Keep the
            # Android field wrappers, but neither duplicate helper nor fields.
            conflicts = re.compile(r'^<<<<<<<[^\n]*\n(.*?)^=======\n(.*?)^>>>>>>>[^\n]*\n', re.M | re.S)
            pieces = conflicts.findall(merged.stdout.decode('utf-8'))
            if len(pieces) == 2 and 'formatReasoningLevelsLabel' in pieces[0][0] and 'row.contextWindow' in pieces[1][1]:
                choices = iter((pieces[0][1], pieces[1][0]))
                return conflicts.sub(lambda match: next(choices), merged.stdout.decode('utf-8'))
        if merged.returncode and name == 'components/usage/UsageDateRangePicker.tsx':
            conflicts = re.compile(r'^<<<<<<<[^\n]*\n(.*?)^=======\n(.*?)^>>>>>>>[^\n]*\n', re.M | re.S)
            pieces = conflicts.findall(merged.stdout.decode('utf-8'))
            if len(pieces) == 3 and 'parseDateInput' in pieces[0][0] and 'getDayBoundaryTs' in pieces[0][1]:
                # Keep upstream's complete-day boundaries and partial-year fix;
                # mobile width and placement merge without conflict.
                return conflicts.sub(lambda match: match.group(2), merged.stdout.decode('utf-8'))
        if merged.returncode and name == 'icons/extracted/metadata.ts':
            conflicts = re.compile(r'^<<<<<<<[^\n]*\n(.*?)^=======\n(.*?)^>>>>>>>[^\n]*\n', re.M | re.S)
            pieces = conflicts.findall(merged.stdout.decode('utf-8'))
            if len(pieces) == 1 and not pieces[0][0].strip() and 'fastaitoken:' in pieces[0][1]:
                return conflicts.sub(lambda match: match.group(2), merged.stdout.decode('utf-8'))
        if merged.returncode:
            target = PROJECT.parent / 'builds/ccs-provider-startup-2026-12-07/ui-merge-conflicts' / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(merged.stdout)
            CONFLICTS.append(str(target))
        return merged.stdout.decode('utf-8')

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    previous = PROJECT / 'src/upstream-manifest.json'
    baseline = json.loads(previous.read_text(encoding='utf-8'))['commit'] if previous.is_file() else OLD_BASE
    parser.add_argument('--baseline', default=baseline)
    parser.add_argument('--check', action='store_true', help='Validate pinned, clean and matching sources without writing output')
    args = parser.parse_args()
    version, commit = verify_upstream()
    if args.check:
        print(json.dumps(dict(preflight='passed', version=version, commit=commit, outputWritten=False)))
        return
    with tarfile.open(fileobj=io.BytesIO(git('archive', args.baseline, 'src', binary=True))) as tree:
        original = {item.name[4:]: tree.extractfile(item).read() for item in tree.getmembers() if item.isfile()}
    outputs, sources, merged = {}, {}, []
    for local in sorted(DEST.rglob('*')):
        if not local.is_file(): continue
        name = local.relative_to(DEST).as_posix()
        source = SOURCE / name
        if name in ANDROID_MODULES or not source.is_file(): continue
        raw = source.read_bytes()
        if source.suffix in ('.ts', '.tsx', '.json', '.css'):
            after = adapt(name, raw.decode('utf-8'))
            if name in MOBILE_PATCHES and name in original:
                after = merge_mobile(name, local.read_text(encoding='utf-8'), adapt(name, original[name].decode('utf-8')), after)
                merged.append(name)
            if name == 'components/providers/forms/CodexFormFields.tsx':
                after = after.replace('<ReasoningLevelsEditor', '<ReasoningLevelsPicker')
            outputs[name] = after.encode('utf-8')
        else: outputs[name] = raw
        sources[name] = raw
    if CONFLICTS:
        raise RuntimeError('Review mobile merge conflicts: ' + '; '.join(CONFLICTS))
    pending = list(outputs)
    imports = re.compile(r'(?:from\s*|import\s*\(|import\s*)["\x27]([^"\x27]+)')
    while pending:
        name = pending.pop()
        if Path(name).suffix not in ('.ts', '.tsx'): continue
        for specifier in imports.findall(outputs[name].decode('utf-8')):
            if specifier.startswith('@/vendor/'): relative = Path(specifier[len('@/vendor/'):].split('?')[0])
            elif specifier.startswith('.'): relative = Path(name).parent / specifier.split('?')[0]
            else: continue
            relative = Path(os.path.normpath(str(relative)))
            if '..' in relative.parts: continue
            candidates = [relative, *[Path(str(relative) + suffix) for suffix in ('.ts', '.tsx', '.json', '.css')], relative / 'index.ts', relative / 'index.tsx']
            for candidate in candidates:
                dependency = candidate.as_posix()
                if dependency in outputs or (DEST / candidate).is_file(): break
                source = SOURCE / candidate
                if not source.is_file(): continue
                raw = source.read_bytes()
                outputs[dependency] = (adapt(dependency, raw.decode('utf-8')).encode('utf-8') if source.suffix in ('.ts', '.tsx', '.json', '.css') else raw)
                sources[dependency] = raw
                pending.append(dependency)
                break
    for name, content in outputs.items():
        target = DEST / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    support_files = {
        'codexTemplates.ts': SOURCE / 'config/codexTemplates.ts',
        'textNormalization.ts': SOURCE / 'utils/textNormalization.ts',
        'codex_native_responses_template.json': UPSTREAM / 'src-tauri/src/resources/codex_native_responses_template.json',
        'gpt5_5_template.json': UPSTREAM / 'src-tauri/src/resources/gpt5_5_template.json',
    }
    for name, source in support_files.items():
        (PROJECT / 'src/upstream' / name).write_bytes(source.read_bytes())
    presentation = (SOURCE / 'components/providers/presentation.ts').read_text(encoding='utf-8')
    queue = presentation[presentation.index('export function queueMoveSortUpdates('):presentation.index('export interface SwitchModeInput')]
    (DEST / 'utils/queueSort.ts').write_text('import type { Provider } from "../types";\n\n' + queue, encoding='utf-8')
    for language in ('en','de','ja','ko','ru','tr','zh-TW'):
        source = SOURCE / f'i18n/locales/{language}.json'
        (PROJECT / 'src/i18n' / source.name).write_bytes(source.read_bytes())
    locale = PROJECT / 'src/i18n/zh.json'
    current = json.loads(locale.read_text(encoding='utf-8'))
    def merge(target, source):
        for key, value in source.items():
            if isinstance(target.get(key), dict) and isinstance(value, dict): merge(target[key], value)
            else: target[key] = value
    merge(current, json.loads((SOURCE / 'i18n/locales/zh.json').read_text(encoding='utf-8')))
    locale.write_text(json.dumps(current, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    manifest = dict(version=version, commit=commit, license='MIT', androidModules=sorted(ANDROID_MODULES),
                    mobileMerged=sorted(merged), files=[dict(path=name, sha256=hashlib.sha256(raw).hexdigest()) for name, raw in sorted(sources.items())])
    manifest['supportFiles'] = [dict(path='upstream/' + name, source=source.relative_to(UPSTREAM).as_posix(), sha256=hashlib.sha256(source.read_bytes()).hexdigest()) for name, source in support_files.items()]
    manifest['substitutions'] = ['Alias imports -> scoped vendor graph; Tauri transport -> Android bridge',
        'Desktop shell, directory settings and updater are not installed on Android',
        'Default visible application remains Codex; native drag regions disabled',
        'Android session identity and bounded-scan warnings retained in shared usage types',
        'Shared reasoning picker accepts the mobile form label target ID',
        'Mobile presentation changes are merged; source hashes describe original upstream bytes']
    (PROJECT / 'src/upstream-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(version=version, commit=commit, sourceFiles=len(sources), mobileMerged=merged)))

if __name__ == '__main__': main()
