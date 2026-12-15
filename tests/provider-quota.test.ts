import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  providerQuotaMessage,
  providerQuotaRows,
  providerQuotaSource,
  quotaResetText,
} from "../src/android/providerQuota.ts";
import type { SubscriptionQuota } from "../src/vendor/types/subscription.ts";

const quota: SubscriptionQuota = {
  tool: "codex_oauth",
  credentialStatus: "valid",
  credentialMessage: null,
  success: true,
  tiers: [
    { name: "five_hour", utilization: 15.5, resetsAt: "2026-12-15T03:05:00Z" },
    { name: "seven_day", utilization: 100, resetsAt: null },
  ],
  extraUsage: null,
  error: null,
  queriedAt: 1,
};

test("official quota maps actual upstream windows to remaining values without inventing missing windows", () => {
  assert.deepEqual(providerQuotaRows(quota), [
    {
      name: "five_hour",
      label: "5 小时",
      remaining: 84.5,
      resetsAt: "2026-12-15T03:05:00Z",
    },
    { name: "seven_day", label: "每周", remaining: 0, resetsAt: null },
  ]);
  assert.deepEqual(providerQuotaRows({ ...quota, tiers: [] }), []);
  assert.deepEqual(
    providerQuotaRows({ ...quota, credentialStatus: "expired" }),
    [],
  );
  assert.deepEqual(
    providerQuotaRows({
      ...quota,
      tiers: [
        { name: "30_day", utilization: -2, resetsAt: "invalid" },
        { name: "five_hour", utilization: 101, resetsAt: null },
        { name: "unknown", utilization: NaN, resetsAt: null },
      ],
    }).map((row) => [row.label, row.remaining, row.resetsAt]),
    [
      ["30 天", 100, null],
      ["5 小时", 0, null],
    ],
  );
});

test("account binding takes priority over CLI identity and custom providers have no official query", () => {
  const provider: any = { authKind: "apiKey", category: "custom" };
  assert.equal(providerQuotaSource(provider), null);
  assert.equal(
    providerQuotaSource({ ...provider, authKind: "official" }),
    "cli",
  );
  assert.equal(
    providerQuotaSource({ ...provider, meta: { providerType: "codex_oauth" } }),
    "managed",
  );
  assert.equal(
    providerQuotaSource({
      ...provider,
      authKind: "official",
      meta: {
        authBinding: {
          source: "managed_account",
          authProvider: "codex_oauth",
          accountId: "other",
        },
      },
    }),
    "managed",
  );
});

test("reset countdown preserves absent/invalid values and recognizes elapsed reset times", () => {
  const now = Date.parse("2026-12-15T02:00:00Z");
  assert.equal(quotaResetText(null, now), null);
  assert.equal(quotaResetText("invalid", now), null);
  assert.equal(
    quotaResetText("2026-12-15T03:05:00Z", now),
    "1 小时 5 分钟后重置",
  );
  assert.equal(
    quotaResetText("2026-12-17T03:05:00Z", now),
    "2 天 1 小时后重置",
  );
  assert.equal(quotaResetText("2026-12-15T02:00:00Z", now), "等待重置");
});

test("unavailable, manual-only and expired states expose actionable text without successful quota bars", () => {
  assert.equal(providerQuotaMessage(undefined, true, false), "点刷新查询额度");
  assert.equal(
    providerQuotaMessage(undefined, false, true),
    "正在查询官方额度…",
  );
  assert.equal(
    providerQuotaMessage(
      { ...quota, success: false, credentialStatus: "expired" },
      false,
      false,
    ),
    "登录已失效，请重新登录",
  );
  assert.equal(
    providerQuotaMessage(
      { ...quota, success: false, credentialStatus: "not_found" },
      false,
      false,
    ),
    "尚未登录 Codex 官方账号",
  );
  assert.equal(providerQuotaMessage(quota, false, false), null);
});

test("upstream subscription API reaches real Android native quota commands with the selected account", async (t) => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const output = await build({
    absWorkingDir: root,
    stdin: {
      contents:
        'export { subscriptionApi } from "./src/vendor/lib/api/subscription";',
      resolveDir: root,
      loader: "ts",
    },
    alias: { "@": root + "src" },
    bundle: true,
    format: "cjs",
    platform: "node",
    write: false,
    logLevel: "silent",
  });
  const sent: any[] = [];
  const port = {
    onmessage: null as any,
    postMessage: (message: string) => sent.push(JSON.parse(message)),
  };
  const before = (globalThis as any).window;
  (globalThis as any).window = { CCSwitch: port };
  t.after(() => {
    if (before === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = before;
  });
  const loaded = { exports: {} as any };
  new Function("require", "module", "exports", output.outputFiles[0].text)(
    createRequire(import.meta.url),
    loaded,
    loaded.exports,
  );
  const api = loaded.exports.subscriptionApi;
  for (const [run, command, payload] of [
    [
      () => api.getCodexOauthQuota("bound-account"),
      "get_codex_oauth_quota",
      { accountId: "bound-account" },
    ],
    [
      () => api.getCodexOauthQuota(null),
      "get_codex_oauth_quota",
      { accountId: null },
    ],
    [() => api.getQuota("codex"), "get_subscription_quota", { tool: "codex" }],
  ] as const) {
    const pending = run();
    const request = sent.shift();
    assert.equal(request.method, "native");
    assert.deepEqual(request.args, { command, payload });
    port.onmessage({
      data: JSON.stringify({ id: request.id, ok: true, result: quota }),
    });
    assert.deepEqual(await pending, quota);
  }
});
