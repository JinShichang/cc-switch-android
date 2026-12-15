import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { currentLocale, mt } from "../i18n";
import { Clock, RefreshCw } from "lucide-react";
import {
  countdownStr,
  resetCreditsLine,
  tierLine,
} from "../vendor/components/quota/quotaRules";
import { quotaLinePace } from "../vendor/components/quota/quotaPace";
import { QuotaPaceBadge } from "../vendor/components/quota/QuotaPaceBadge";
import type { Provider } from "../core/types";
import {
  useCodexOauthQuota,
  useSubscriptionQuota,
} from "../vendor/lib/query/subscription";
import type { SubscriptionQuota } from "../vendor/types/subscription";
import {
  providerQuotaMessage,
  providerQuotaRows,
  providerQuotaSource,
  quotaResetText,
} from "./providerQuota";

export interface ProviderQuotaProps {
  provider: Provider;
  isCurrent?: boolean;
}

/** Same upstream query/cache and native endpoint as the desktop provider footer. */
export function ProviderQuota({
  provider,
  isCurrent = false,
}: ProviderQuotaProps) {
  const source = providerQuotaSource(provider);
  if (!source) return null;
  return source === "managed" ? (
    <ManagedQuota provider={provider} isCurrent={isCurrent} />
  ) : (
    <CliQuota isCurrent={isCurrent} />
  );
}

function ManagedQuota({ provider, isCurrent }: Required<ProviderQuotaProps>) {
  const query = useCodexOauthQuota(provider.meta, { autoQuery: isCurrent });
  return (
    <QuotaView
      quota={query.data}
      loading={query.isFetching}
      manualIdle={query.manualIdle}
      refresh={() => {
        void query.refetch();
      }}
    />
  );
}

function CliQuota({ isCurrent }: { isCurrent: boolean }) {
  const query = useSubscriptionQuota("codex", true, isCurrent);
  return (
    <QuotaView
      quota={query.data}
      loading={query.isFetching}
      manualIdle={query.manualIdle}
      refresh={() => {
        void query.refetch();
      }}
    />
  );
}

export function QuotaView({
  quota,
  loading,
  manualIdle,
  refresh,
}: {
  quota?: SubscriptionQuota;
  loading: boolean;
  manualIdle: boolean;
  refresh: () => void;
}) {
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const rows = providerQuotaRows(quota, mt);
  const credits = rows.length
    ? resetCreditsLine(t, quota?.resetCredits, { now, locale: currentLocale() })
    : null;
  const message = providerQuotaMessage(quota, manualIdle, loading, mt);
  return (
    <section
      className="provider-quota"
      aria-label={mt("Codex 官方订阅额度")}
      aria-busy={loading}
    >
      <div className="provider-quota-heading">
        <span>
          {mt("官方额度")}
          {quota?.planName ? ` · ${quota.planName}` : ""}
        </span>
        <button
          type="button"
          className="provider-quota-refresh"
          onClick={refresh}
          disabled={loading}
          aria-label={mt("刷新官方额度")}
          title={mt("刷新官方额度")}
        >
          <RefreshCw
            size={13}
            className={loading ? "animate-spin" : undefined}
          />
        </button>
      </div>
      {message ? (
        <p className="provider-quota-message" role="status">
          {message}
        </p>
      ) : null}
      {rows.map((row, index) => {
        const tier = quota?.tiers.find((tier) => tier.name === row.name);
        const pace =
          tier && index === 0
            ? quotaLinePace(tierLine(t, tier, row.label), {
                now,
                queriedAt: quota?.queriedAt,
              })
            : null;
        return (
          <div className="provider-quota-window" key={row.name}>
            <div className="provider-quota-label">
              <span>{row.label}</span>
              <strong>
                {mt("剩余 {{percent}}%", {
                  percent: Math.round(row.remaining),
                })}
              </strong>
              <QuotaPaceBadge pace={pace} />
              {credits && index === rows.length - 1 && (
                <span title={credits.detail}>{credits.short}</span>
              )}
            </div>
            <progress
              max={100}
              value={row.remaining}
              aria-label={mt("{{label}}剩余额度", { label: row.label })}
            />
            {row.resetsAt ? (
              <time
                dateTime={row.resetsAt}
                title={new Date(row.resetsAt).toLocaleString(currentLocale())}
                aria-label={quotaResetText(row.resetsAt, now, mt) ?? undefined}
                className="inline-flex items-center gap-1"
              >
                <Clock size={11} />
                {countdownStr(row.resetsAt, now) ?? mt("等待重置")}
              </time>
            ) : null}
          </div>
        );
      })}
      {quota?.queriedAt ? (
        <small className="provider-quota-updated">
          {mt("更新于")}{" "}
          {new Date(quota.queriedAt).toLocaleTimeString(currentLocale(), {
            hour: "2-digit",
            minute: "2-digit",
          })}
          {loading ? ` · ${mt("正在刷新")}` : ""}
        </small>
      ) : null}
    </section>
  );
}
