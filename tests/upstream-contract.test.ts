import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { build } from "esbuild";
import {
  exportProviders,
  importProviders,
  newProvider,
  validateProvider,
} from "../src/core/codex.ts";

test("4.0.49 model flags and optional Chat reasoning survive portable provider round trips", () => {
  const provider = newProvider();
  provider.name = "Upgrade contract fixture";
  provider.settingsConfig.modelCatalog = {
    models: [
      { model: "gpt-5.5", fast: true, lite: false },
      { model: "gpt-5.6", fast: false, lite: true },
      { model: "unconfigured-model" },
    ],
  };
  provider.meta = {
    apiFormat: "openai_chat",
    codexChatReasoning: {
      supportsThinking: true,
      supportsEffort: true,
      thinkingParam: "none",
      effortParam: "reasoning.effort",
    },
  };
  const expectedModels = structuredClone(provider.settingsConfig.modelCatalog.models);
  for (const includeKeys of [true, false]) {
    const restored = importProviders(exportProviders([provider], includeKeys)).providers[0];
    assert.deepEqual(restored.settingsConfig.modelCatalog?.models, expectedModels);
    assert.deepEqual(restored.meta?.codexChatReasoning, provider.meta.codexChatReasoning);
    assert.equal("fast" in restored.settingsConfig.modelCatalog!.models[2], false);
    assert.equal("lite" in restored.settingsConfig.modelCatalog!.models[2], false);
  }
  const untouched = newProvider();
  untouched.name = "Default Chat fixture";
  untouched.meta = { apiFormat: "openai_chat" };
  assert.equal("codexChatReasoning" in validateProvider(untouched).meta!, false);
});

test("upstream model editing and native transport keep explicit flags, login intent and failed route results", async (t) => {
  // Bundle the production modules in memory so their real alias imports and
  // extensionless browser imports run under Node. No test reimplementation of
  // the mapper, auth API, Android command router or JSON bridge is used.
  const root = fileURLToPath(new URL("../", import.meta.url));
  const output = await build({
    absWorkingDir: root,
    stdin: {
      contents: [
        'export * from "./src/vendor/components/providers/forms/hooks/useCodexConfigState";',
        'export { authStartLogin, authPollForAccount } from "./src/vendor/lib/api/auth";',
        'export { proxyApi } from "./src/vendor/lib/api/proxy";',
        'export { invoke as bridgeInvoke } from "./src/bridge";',
      ].join("\n"),
      resolveDir: root,
      sourcefile: "upgrade-contract-entry.ts",
      loader: "ts",
    },
    alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node24",
    write: false,
    logLevel: "silent",
  });
  const sent: { id: string; method: string; args: any }[] = [];
  const port = {
    onmessage: null as null | ((event: { data: string }) => void),
    postMessage: (message: string) => sent.push(JSON.parse(message)),
  };
  const originalWindow = (globalThis as any).window;
  (globalThis as any).window = { CCSwitch: port };
  t.after(() => {
    if (originalWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = originalWindow;
  });
  const loaded = { exports: {} as Record<string, any> };
  new Function("require", "module", "exports", output.outputFiles[0].text + "\n//# sourceURL=ccs-upgrade-contract.cjs")(
    createRequire(import.meta.url), loaded, loaded.exports,
  );
  const api = loaded.exports;
  const reply = (request: (typeof sent)[number], response: Record<string, unknown>) =>
    port.onmessage!({ data: JSON.stringify({ id: request.id, ...response }) });
  const take = () => {
    const request = sent.shift();
    assert.ok(request, "production bridge must send a request");
    return request;
  };

  await t.test("form load preserves per-model Fast/Lite and native Responses profile fields", () => {
    const mapped = api.mapCodexCatalogModelForForm({
      model: "gpt-5.5",
      display_name: "Fixture",
      context_window: 272000,
      fast: false,
      lite: true,
      supports_parallel_tool_calls: false,
      input_modalities: ["text", "image"],
      base_instructions: "Keep this upstream profile",
      reasoning_levels: ["low", "high"],
      default_reasoning_level: "high",
    });
    assert.deepEqual(mapped, {
      model: "gpt-5.5",
      displayName: "Fixture",
      contextWindow: 272000,
      fast: false,
      lite: true,
      supportsParallelToolCalls: false,
      inputModalities: ["text", "image"],
      baseInstructions: "Keep this upstream profile",
      reasoningLevels: ["low", "high"],
      defaultReasoningLevel: "high",
    });
    const defaults = api.mapCodexCatalogModelForForm({ model: "plain-model" });
    assert.equal("fast" in defaults, false);
    assert.equal("lite" in defaults, false);
  });

  await t.test("legacy Fast migration honors explicit false and leaves non-GPT rows unchanged", () => {
    const models = [
      { model: "openai/gpt-5.5", lite: false },
      { model: "gpt-5.6", fast: false, lite: true },
      { model: "qwen3-fixture" },
    ];
    const before = structuredClone(models);
    assert.equal(typeof api.migrateLegacyOfficialSpeedTiers, "function");
    assert.deepEqual(api.migrateLegacyOfficialSpeedTiers(models, true), [
      { model: "openai/gpt-5.5", fast: true, lite: false },
      { model: "gpt-5.6", fast: false, lite: true },
      { model: "qwen3-fixture" },
    ]);
    assert.deepEqual(models, before, "opening the editor must not mutate stored rows");
    assert.deepEqual(api.migrateLegacyOfficialSpeedTiers(models, false), before);
  });

  await t.test("Codex login mode and reauthentication target reach native API without desktop substitution", async () => {
    const pending = api.authStartLogin("codex_oauth", undefined, "existing-account", "device_code");
    const request = take();
    assert.equal(request.method, "native");
    assert.deepEqual(request.args, {
      command: "auth_start_login",
      payload: {
        authProvider: "codex_oauth",
        githubDomain: null,
        targetAccountId: "existing-account",
        loginMethod: "device_code",
      },
    });
    const login = { device_code: "fixture-only", interval: 5 };
    reply(request, { ok: true, result: login });
    assert.deepEqual(await pending, login);

    const poll = api.authPollForAccount("codex_oauth", "fixture-only");
    const polling = take();
    assert.deepEqual(polling.args, {
      command: "auth_poll_for_account",
      payload: { authProvider: "codex_oauth", deviceCode: "fixture-only", githubDomain: null },
    });
    reply(polling, { ok: true, result: null });
    assert.equal(await poll, null, "pending authorization stays pending");
  });

  await t.test("failed route rejects while concurrent authoritative mode read still resolves correctly", async () => {
    const route = api.proxyApi.setProxyRoute("codex", "unavailable-provider");
    const routeRequest = take();
    assert.deepEqual(routeRequest.args, {
      command: "set_proxy_route",
      payload: { appType: "codex", providerId: "unavailable-provider" },
    });
    const rejected = assert.rejects(route, (error: any) => {
      assert.equal(error.code, "upstream_error");
      assert.equal(error.message, "Fixture route write refused");
      return true;
    });
    const mode = api.proxyApi.getAppMode("codex");
    const modeRequest = take();
    assert.notEqual(routeRequest.id, modeRequest.id);
    const previous = { mode: "direct", attached: false, routeProviderId: "previous", directProviderId: "official" };
    reply(modeRequest, { ok: true, result: previous });
    reply(routeRequest, { ok: false, error: { code: "upstream_error", message: "Fixture route write refused" } });
    assert.deepEqual(await mode, previous);
    await rejected;
  });

  await t.test("saving sends explicit false and omits unspecified Chat switches", async () => {
    const provider = newProvider();
    provider.name = "Wire fixture";
    provider.settingsConfig.modelCatalog = {
      models: [{ model: "gpt-5.5", fast: false, lite: true }],
    };
    provider.meta = {
      apiFormat: "openai_chat",
      codexChatReasoning: { supportsEffort: true, thinkingParam: "none", supportsThinking: undefined },
    };
    const saved = api.bridgeInvoke("saveProvider", { provider });
    const request = take();
    assert.equal(request.method, "saveProvider");
    assert.deepEqual(request.args.provider.settingsConfig.modelCatalog.models, provider.settingsConfig.modelCatalog.models);
    assert.deepEqual(request.args.provider.meta.codexChatReasoning, { supportsEffort: true, thinkingParam: "none" });
    reply(request, { ok: true, result: { saved: true, runtimeConfirmed: false } });
    assert.deepEqual(await saved, { saved: true, runtimeConfirmed: false });
    assert.equal(sent.length, 0);
  });
});
