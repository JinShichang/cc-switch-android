import type { Provider } from "../core/types";
import type { SubscriptionQuota } from "../vendor/types/subscription";

/** Managed OAuth always uses its bound account, never the CLI's current login. */
export function providerQuotaSource(
  provider: Provider,
): "managed" | "cli" | null {
  if (provider.meta?.providerType === "codex_oauth") return "managed";
  const binding = provider.meta?.authBinding;
  if (
    binding?.source === "managed_account" &&
    binding.authProvider === "codex_oauth"
  )
    return "managed";
  return provider.authKind === "official" ? "cli" : null;
}

const labels: Record<string, string> = {
  five_hour: "5 小时",
  seven_day: "每周",
  weekly_limit: "每周",
  "30_day": "30 天",
};
type Translate = (source: string, values?: Record<string, unknown>) => string;
const defaultTranslate: Translate = (source, values) =>
  source.replace(/\{\{(\w+)\}\}/g, (_, key) => String(values?.[key] ?? ""));

export function providerQuotaRows(
  quota: SubscriptionQuota | undefined,
  translate: Translate = defaultTranslate,
) {
  if (!quota?.success || quota.credentialStatus !== "valid") return [];
  return quota.tiers
    .filter((tier) => Number.isFinite(tier.utilization))
    .map((tier) => ({
      name: tier.name,
      label: labels[tier.name] ? translate(labels[tier.name]) : tier.name,
      remaining: Math.max(0, Math.min(100, 100 - tier.utilization)),
      resetsAt:
        tier.resetsAt && Number.isFinite(Date.parse(tier.resetsAt))
          ? tier.resetsAt
          : null,
    }));
}

export function quotaResetText(
  resetsAt: string | null,
  now = Date.now(),
  translate: Translate = defaultTranslate,
): string | null {
  if (!resetsAt) return null;
  const at = Date.parse(resetsAt);
  if (!Number.isFinite(at)) return null;
  const minutes = Math.ceil((at - now) / 60000);
  if (minutes <= 0) return translate("等待重置");
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  const duration = [
    days ? translate("{{count}} 天", { count: days }) : "",
    hours ? translate("{{count}} 小时", { count: hours }) : "",
    !days && rest ? translate("{{count}} 分钟", { count: rest }) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return translate("{{duration}}后重置", { duration });
}

export function providerQuotaMessage(
  quota: SubscriptionQuota | undefined,
  manualIdle: boolean,
  loading: boolean,
  translate: Translate = defaultTranslate,
) {
  if (!quota)
    return loading
      ? translate("正在查询官方额度…")
      : manualIdle
        ? translate("点刷新查询额度")
        : translate("额度尚未查询");
  if (quota.credentialStatus === "not_found")
    return translate("尚未登录 Codex 官方账号");
  if (quota.credentialStatus === "expired")
    return translate("登录已失效，请重新登录");
  if (quota.credentialStatus === "refresh_pending")
    return translate("等待 Codex 刷新登录");
  if (quota.credentialStatus === "parse_error")
    return translate("无法读取官方登录凭据");
  if (!quota.success) return translate("官方额度查询失败，请重试");
  return providerQuotaRows(quota).length
    ? null
    : translate("官方尚未返回额度窗口");
}
