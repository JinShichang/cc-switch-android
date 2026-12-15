import "./providers.css";
import {
  ArrowDown,
  ArrowUp,
  Minus,
  Pencil,
  Plug,
  Plus,
  Route,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { mt } from "../i18n";
import type { Provider } from "../core/types";
import { formValues } from "../core/codex";
import type {
  CardPresentation,
  ProviderSection,
} from "../vendor/components/providers/presentation";
import { ProviderIconBox } from "../vendor/components/ProviderIconBox";
import { Button } from "../vendor/components/ui/button";
import { resolveManagedAccountId } from "../vendor/lib/authBinding";
import { useCodexOauth } from "../vendor/components/providers/forms/hooks/useCodexOauth";
import { ProviderQuota } from "./ProviderQuotaCard";
import { providerQuotaSource } from "./providerQuota";

function ManagedLogin({ provider }: { provider: Provider }) {
  const { accounts, defaultAccountId } = useCodexOauth();
  const id =
    resolveManagedAccountId(provider.meta, "codex_oauth") ?? defaultAccountId;
  return (
    <>{accounts.find((a) => a.id === id)?.login || mt("Codex 官方登录")}</>
  );
}

export function ProviderRows({
  providers,
  sections,
  activeId,
  disabled,
  onEdit,
  menu,
}: {
  providers: Provider[];
  sections: ProviderSection[];
  activeId: string | null;
  disabled: boolean;
  onEdit: (p: Provider) => void;
  menu: (p: Provider, card: CardPresentation) => ReactNode;
}) {
  const { t } = useTranslation();
  const visible = new Map(providers.map((p) => [p.id, p]));
  return (
    <div className="switch-groups">
      {sections.map((section) => {
        const items = section.items.filter((item) =>
          visible.has(item.provider.id),
        );
        if (!items.length && (!section.emptyText || section.items.length))
          return null;
        return (
          <section key={section.key} className="switch-section">
            {section.title && (
              <h3 title={section.help?.body}>{section.title}</h3>
            )}
            {!items.length && <p className="muted">{section.emptyText}</p>}
            {items.map(({ provider: { id }, presentation: card }) => {
              const p = visible.get(id)!;
              const source = providerQuotaSource(p);
              const address = formValues(p).baseUrl || p.websiteUrl;
              return (
                <article className="switch-card" key={id} data-tone={card.tone}>
                  <div className="switch-id">
                    <ProviderIconBox
                      icon={p.icon?.trim() || (source ? "openai" : undefined)}
                      name={p.name}
                      color={p.iconColor}
                      className="bg-surface text-fg-1"
                      fallbackClassName="bg-transparent text-fg-2"
                    />
                    <div className="min-w-0">
                      <div className="switch-name">
                        <strong className="truncate" title={p.name}>
                          {p.name}
                        </strong>
                        {card.chips.map((c) => (
                          <span
                            key={c.key}
                            title={c.title}
                            data-tone={c.tone}
                            className="switch-chip"
                          >
                            {c.label}
                          </span>
                        ))}
                      </div>
                      <p className="truncate">
                        {source === "managed" ? (
                          <ManagedLogin provider={p} />
                        ) : (
                          address ||
                          (source ? mt("Codex 官方登录") : formValues(p).model)
                        )}
                      </p>
                    </div>
                  </div>
                  <ProviderQuota provider={p} isCurrent={activeId === id} />
                  <div className="switch-actions">
                    {card.status && (
                      <span
                        className="switch-status"
                        data-tone={card.status.dot}
                      >
                        {card.status.label}
                      </span>
                    )}
                    {card.move && (
                      <>
                        <Button
                          variant="quiet"
                          size="icon"
                          disabled={disabled || !card.move.onUp}
                          aria-label={mt("上移")}
                          onClick={card.move.onUp}
                        >
                          <ArrowUp size={16} />
                        </Button>
                        <Button
                          variant="quiet"
                          size="icon"
                          disabled={disabled || !card.move.onDown}
                          aria-label={mt("下移")}
                          onClick={card.move.onDown}
                        >
                          <ArrowDown size={16} />
                        </Button>
                      </>
                    )}
                    {card.buttons.map((b) => {
                      const Icon = ["add", "queueAdd"].includes(b.key)
                        ? Plus
                        : ["remove", "queueRemove"].includes(b.key)
                          ? Minus
                          : b.key === "routeHere"
                            ? Route
                            : Plug;
                      return (
                        <Button
                          key={b.key}
                          variant="quiet"
                          size="icon"
                          title={b.disabledReason || b.label}
                          aria-label={b.label + " " + p.name}
                          disabled={disabled || !!b.disabledReason}
                          onClick={b.onClick}
                        >
                          <Icon size={16} />
                        </Button>
                      );
                    })}
                    <Button
                      variant="quiet"
                      size="icon"
                      title={card.editDisabledReason || t("common.edit")}
                      aria-label={mt("编辑 {{name}}", { name: p.name })}
                      disabled={!!card.editDisabledReason}
                      onClick={() => onEdit(p)}
                    >
                      <Pencil size={15} />
                    </Button>
                    {menu(p, card)}
                  </div>
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
