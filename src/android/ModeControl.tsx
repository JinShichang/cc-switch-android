import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { invoke, isNative } from "../bridge";
import type { Provider } from "../core/types";
import type {
  AppMode,
  AppModeView,
  ProxyStack,
  GlobalProxyConfig,
  FailoverQueueItem,
} from "../vendor/types/proxy";
import { ModeTabs } from "../vendor/components/providers/mode/ModeTabs";
import {
  ModeDialog,
  type ModeDialogState,
} from "../vendor/components/providers/mode/ModeDialog";
import { StackSettingsSheet } from "../vendor/components/providers/mode/StackSettingsSheet";
import { RouteSettingsSheet } from "../vendor/components/providers/mode/RouteSettingsSheet";
import { Button } from "../vendor/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "../vendor/components/ui/sheet";
import { Input } from "../vendor/components/ui/input";
import { Switch } from "../vendor/components/ui/switch";
import { AutoFailoverConfigPanel } from "../vendor/components/proxy/AutoFailoverConfigPanel";
import {
  buildSwitchSections,
  type ProviderSection,
  queueMoveSortUpdates,
} from "../vendor/components/providers/presentation";
import { mt } from "../i18n";
import { getRoutingReason } from "../vendor/utils/routingReason";
import {
  stackSubagentSettings,
  stackSubagentValue,
} from "../vendor/components/providers/mode/StackSubagentFields";
import type { Settings } from "../vendor/types";

import { HistoryFilterControl } from "./FilterControl";

export async function ensureRouterBackground() {
  const status = await invoke<{
    unrestricted: boolean;
    notifications: boolean;
  }>("backgroundStatus");
  if (!status.unrestricted) {
    const settings = window.confirm(
      mt(
        "本机路由与聚合需要 CC Switch 持续在后台运行。请关闭电池优化、允许后台活动，并在一加手机中取消后台限制。现在打开后台运行设置？",
      ),
    );
    if (settings) await invoke("openBatterySettings");
  }
  await invoke("requestNotifications");
  await invoke("startRouter");
}

export function ModeControl({
  providers,
  onChanged,
  onError,
  connected,
  currentId,
  onDirect,
  children,
}: {
  providers: Provider[];
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  connected: boolean;
  currentId?: string | null;
  onDirect: (provider: Provider) => void;
  children: (
    sections: ProviderSection[],
    activeId: string | null,
    locked: boolean,
  ) => React.ReactNode;
}) {
  const [mode, setMode] = useState<AppModeView>({
    mode: "direct",
    attached: false,
    routeProviderId: null,
    directProviderId: null,
  });
  const [view, setView] = useState<AppMode>("direct");
  const [stack, setStack] = useState<ProxyStack>({
    active: false,
    members: [],
  });
  const [dialog, setDialog] = useState<ModeDialogState | null>(null);
  const [routeSettings, setRouteSettings] = useState(false),
    [stackSettings, setStackSettings] = useState(false);
  const [failover, setFailover] = useState(false),
    [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<FailoverQueueItem[]>([]),
    [global, setGlobal] = useState<GlobalProxyConfig | null>(null);
  const [moreSettings, setMoreSettings] = useState(false);
  const [ready, setReady] = useState(false);
  const lastMode = useRef<AppMode>();
  const [settings, setSettings] = useState<Settings | null>(null);
  const { t } = useTranslation();
  const query = useQueryClient();
  const native = (command: string, payload: Record<string, unknown> = {}) =>
    invoke<any>("native", { command, payload });
  const refresh = async () => {
    if (!isNative || !connected) return;
    const [mode, stack, failover, queue, config, settings] = await Promise.all([
      native("get_app_mode"),
      native("get_proxy_stack"),
      native("get_auto_failover_enabled"),
      native("get_failover_queue"),
      native("get_global_proxy_config"),
      native("get_settings"),
    ]);
    setMode(mode);
    setStack(stack);
    setFailover(failover);
    setQueue(queue);
    setGlobal(config);
    setSettings(settings);
    setReady(true);
    if (lastMode.current !== mode.mode) {
      lastMode.current = mode.mode;
      setView(mode.mode);
    }
  };
  useEffect(() => {
    refresh().catch((e) => onError(e.message));
    const event = () => refresh().catch(() => {});
    window.addEventListener("provider-data-changed", event);
    window.addEventListener("provider-switched", event);
    return () => {
      window.removeEventListener("provider-data-changed", event);
      window.removeEventListener("provider-switched", event);
    };
  }, [providers, connected]);
  const change = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      await refresh();
      await onChanged();
      await query.invalidateQueries();
    } catch (e) {
      // A multi-step transition may already have changed the native mode.
      // Reload the authoritative state without replacing the original error.
      await Promise.allSettled([
        refresh(),
        onChanged(),
        query.invalidateQueries(),
      ]);
      onError((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const moveQueue = (providerId: string, delta: -1 | 1) => {
    const updates = queueMoveSortUpdates(
      queue,
      Object.fromEntries(providers.map((p) => [p.id, p])),
      providerId,
      delta,
    );
    return updates
      ? change(() => native("update_provider_sort_order", { updates }))
      : Promise.resolve();
  };
  const stale = stack.staleClients;
  const directId = ready ? mode.directProviderId : (currentId ?? null);
  const activeId = mode.mode === "direct" ? directId : mode.routeProviderId;
  const run = (command: string, providerId: string, extra = {}) =>
    void change(() => native(command, { providerId, ...extra })).catch(
      () => {},
    );
  const byId = new Map(providers.map((p) => [p.id, p]));
  const reason = (p: Provider) => getRoutingReason("codex", p, t) ?? "";
  const sections = buildSwitchSections({
    app: "codex",
    t,
    providers,
    active: mode.mode,
    view,
    directId,
    routeId: mode.routeProviderId,
    failoverOn: failover,
    queue: queue.map((item) => item.providerId),
    serviceRunning: mode.attached,
    stackMembers: new Map(
      stack.members.map((m) => [m.providerId, m.memberModels]),
    ),
    routingReason: (p) => reason(byId.get(p.id)!),
    actions: {
      switchDirect: (p) => onDirect(byId.get(p.id)!),
      needsRouteDialog: (p) =>
        setDialog({
          kind: "needsRoute",
          providerId: p.id,
          reason: reason(byId.get(p.id)!),
        }),
      exitAndUse: (p) => setDialog({ kind: "exit", useProviderId: p.id }),
      routeTo: (p) => run("set_proxy_route", p.id),
      queueAdd: (p) => run("add_to_failover_queue", p.id),
      queueRemove: (p) => run("remove_from_failover_queue", p.id),
      queueMove: (p, d) => void moveQueue(p.id, d).catch(() => {}),
      stackAdd: (p) => run("set_proxy_stack_member", p.id, { enabled: true }),
      stackRemove: (p) =>
        run("set_proxy_stack_member", p.id, { enabled: false }),
      stackSetDefault: (p) => run("set_proxy_route", p.id),
    },
  });
  const list = children(sections, activeId, busy || !connected || !ready);
  if (!connected) return <>{list}</>;
  return (
    <section className="mobile-mode-control">
      <ModeTabs
        modes={["direct", "route", "stack"]}
        active={mode.mode}
        view={view}
        onView={setView}
        failover={
          view === "route"
            ? {
                enabled: failover,
                disabled: busy,
                onChange: (enabled) =>
                  void change(() =>
                    native("set_auto_failover_enabled", { enabled }),
                  ).catch(() => {}),
              }
            : undefined
        }
        onOpenRouteSettings={
          view === "route" ? () => setRouteSettings(true) : undefined
        }
        onOpenStackSettings={
          view === "stack" ? () => setStackSettings(true) : undefined
        }
      />
      {view === "route" && <HistoryFilterControl onError={onError} />}
      {view !== mode.mode && (
        <div className="mode-entry">
          <p>
            {t("mode.activate.viewing", {
              view: t("mode.names." + view),
              active: t("mode.names." + mode.mode),
              app: "Codex",
            })}
          </p>
          <Button
            size="compact"
            disabled={busy || !ready}
            onClick={() =>
              setDialog(
                view === "direct"
                  ? { kind: "exit" }
                  : { kind: "enter", target: view },
              )
            }
          >
            {t("mode.activate." + view)}
          </Button>
        </div>
      )}
      {mode.mode !== "direct" &&
        stale &&
        (stale.auth || stale.others || stale.daemon) && (
          <div
            role="status"
            className="rounded-control bg-warning-soft px-3 py-2 text-caption text-warning-text"
          >
            {mt("Codex 可能仍使用旧的模型列表或登录；请手动重启 Codex。")}
            <Button
              variant="quiet"
              size="compact"
              disabled={busy}
              onClick={() =>
                void change(() =>
                  native("acknowledge_codex_stale_clients"),
                ).catch(() => {})
              }
            >
              {mt("已重启，关闭提示")}
            </Button>
          </div>
        )}
      {view === "stack" && stack.notice === "routeOwnsCatalog" && (
        <Button
          variant="quiet"
          size="compact"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                mt(
                  "改用 CC Switch 生成的模型目录？将移除当前供应商自己指定的 model_catalog_json。",
                ),
              )
            )
              void change(() => native("adopt_codex_stack_catalog")).catch(
                () => {},
              );
          }}
        >
          {mt("改用聚合模型目录")}
        </Button>
      )}
      {view === "stack" && (
        <>
          {stack.notice && (
            <p role="status" className="text-caption">
              {stack.notice === "routeOwnsCatalog"
                ? mt("默认供应商使用自己的模型目录，聚合模型暂不可见。")
                : stack.notice === "officialModelsUnavailable"
                  ? mt("官方模型列表不可用，请先登录并读取官方模型列表。")
                  : mt(
                      "官方模型列表使用 Codex 提供的缓存；请检查模型和重启提示。",
                    )}
            </p>
          )}
        </>
      )}
      {list}
      <ModeDialog
        app="codex"
        state={dialog}
        active={mode.mode}
        providers={providers}
        directId={mode.directProviderId}
        eligibleIds={providers.map((p) => p.id)}
        defaultPick={mode.routeProviderId ?? mode.directProviderId}
        stackMembers={stack.members.map((member) => ({
          id: member.providerId,
          name:
            providers.find((p) => p.id === member.providerId)?.name ??
            member.providerId,
          models: member.memberModels,
        }))}
        stackSubagent={
          settings
            ? {
                models: stack.subagentModels ?? [],
                value: stackSubagentValue(settings),
              }
            : undefined
        }
        onClose={() => setDialog(null)}
        onEnter={async (target, pick, subagent) => {
          await change(async () => {
            await ensureRouterBackground();
            if (subagent) {
              const current = await native("get_settings");
              await native("save_settings", {
                settings: { ...current, ...stackSubagentSettings(subagent) },
              });
            }
            await native("setMode", { mode: target, providerId: pick });
          });
          setDialog(null);
        }}
        onExit={async (id) => {
          await change(async () => {
            await native("setMode", { mode: "direct" });
            if (id) await native("selectDirect", { providerId: id });
            await invoke("stopRouter");
          });
          setDialog(null);
        }}
        onSwitchDirect={(id) => {
          void change(() => native("selectDirect", { providerId: id }))
            .then(() => setDialog(null))
            .catch(() => {});
        }}
      />
      <RouteSettingsSheet
        app="codex"
        open={routeSettings}
        onOpenChange={setRouteSettings}
        onOpenSettings={() => {
          setRouteSettings(false);
          setMoreSettings(true);
        }}
      />
      <StackSettingsSheet
        open={stackSettings}
        onOpenChange={setStackSettings}
        models={stack.subagentModels ?? []}
        routeOfficial={
          providers.find((p) => p.id === mode.routeProviderId)?.category ===
          "official"
        }
      />
      <Sheet open={moreSettings} onOpenChange={setMoreSettings}>
        <SheetContent
          closeLabel={mt("关闭路由设置")}
          className="overflow-y-auto"
        >
          <SheetHeader>
            <SheetTitle>{mt("本机路由设置")}</SheetTitle>
          </SheetHeader>
          {global && (
            <div className="space-y-4 py-4">
              <label className="block">
                {mt("监听地址")}
                <Input
                  value={global.listenAddress}
                  onChange={(e) =>
                    setGlobal({ ...global, listenAddress: e.target.value })
                  }
                />
              </label>
              <label className="block">
                {mt("监听端口")}
                <Input
                  type="number"
                  min={1}
                  max={65535}
                  value={global.listenPort}
                  onChange={(e) =>
                    setGlobal({ ...global, listenPort: Number(e.target.value) })
                  }
                />
              </label>
              <label className="flex items-center gap-3">
                {mt("记录请求用量")}
                <Switch
                  checked={global.enableLogging}
                  onCheckedChange={(enableLogging) =>
                    setGlobal({ ...global, enableLogging })
                  }
                />
              </label>
              <Button
                disabled={busy}
                onClick={() =>
                  void change(() =>
                    native("update_global_proxy_config", { config: global }),
                  ).catch(() => {})
                }
              >
                {mt("保存")}
              </Button>
              <AutoFailoverConfigPanel appType="codex" />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </section>
  );
}
