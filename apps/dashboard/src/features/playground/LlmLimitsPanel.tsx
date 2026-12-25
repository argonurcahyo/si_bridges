import {
  Activity,
  Coins,
  Cpu,
  Gauge,
  Info,
  Layers,
  RotateCcw,
  Timer,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { teks } from "@/i18n/teks";
import { formatAngka, formatWaktuWib } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LlmMeta } from "@/services/llmPlaygroundService";

export type SessionUsage = {
  prompt: number;
  completion: number;
  reasoning: number;
  total: number;
  requests: number;
};

type LlmLimitsPanelProps = {
  meta: LlmMeta | null;
  sessionUsage: SessionUsage;
  lastPromptTokens: number | null;
  onResetSession: () => void;
};

type LimitTileProps = {
  icon: typeof Gauge;
  label: string;
  value: string;
  hint?: string;
};

function LimitTile({ icon: Icon, label, value, hint }: LimitTileProps) {
  return (
    <div className="rounded-xl border bg-gradient-to-br from-sky-500/10 to-transparent p-3">
      <p className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-medium">
        <Icon className="size-3.5 text-sky-500" aria-hidden="true" />
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
      {hint ? <p className="text-muted-foreground mt-0.5 text-[10px]">{hint}</p> : null}
    </div>
  );
}

function MeterRow({
  label,
  valueText,
  percent,
  tone = "sky",
}: {
  label: string;
  valueText: string;
  percent: number;
  tone?: "sky" | "amber" | "rose" | "emerald";
}) {
  const safePercent = Math.min(100, Math.max(0, percent));
  const barClass = {
    sky: "bg-sky-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
    emerald: "bg-emerald-500",
  }[tone];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-semibold tabular-nums">{valueText}</span>
      </div>
      <div className="bg-muted h-1.5 overflow-hidden rounded-full">
        <div
          className={cn("h-full rounded-full transition-all", barClass)}
          style={{ width: `${safePercent}%` }}
        />
      </div>
    </div>
  );
}

export function LlmLimitsPanel({
  meta,
  sessionUsage,
  lastPromptTokens,
  onResetSession,
}: LlmLimitsPanelProps) {
  const t = teks.playground.limit;
  const limits = meta?.limits ?? {
    contextWindow: 1_048_576,
    requestsPerMinute: 60,
    parallelRequests: 8,
    monthlyTokens: null,
  };
  const metrics = meta?.metrics ?? null;

  const rpmPercent = metrics ? (metrics.requestsLastMinute / limits.requestsPerMinute) * 100 : 0;
  const rpmTone = rpmPercent >= 85 ? "rose" : rpmPercent >= 60 ? "amber" : "sky";

  const parallelPercent = metrics ? (metrics.activeRequests / limits.parallelRequests) * 100 : 0;
  const parallelTone = parallelPercent >= 100 ? "rose" : parallelPercent >= 75 ? "amber" : "sky";

  const contextPercent =
    lastPromptTokens !== null ? (lastPromptTokens / limits.contextWindow) * 100 : 0;
  const contextTone = contextPercent >= 90 ? "rose" : contextPercent >= 70 ? "amber" : "emerald";

  const sessionTotal = sessionUsage.total || sessionUsage.prompt + sessionUsage.completion;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">
          {t.batasDokumen}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <LimitTile
            icon={Layers}
            label={t.contextWindow}
            value={`${formatAngka(limits.contextWindow, 0)} ${t.token}`}
          />
          <LimitTile icon={Timer} label={t.rpm} value={formatAngka(limits.requestsPerMinute, 0)} />
          <LimitTile icon={Cpu} label={t.paralel} value={formatAngka(limits.parallelRequests, 0)} />
          <LimitTile
            icon={Coins}
            label={t.kuotaBulanan}
            value={t.unlimited}
            hint={t.unlimitedCatatan}
          />
        </div>
        <p className="text-muted-foreground flex items-start gap-1.5 text-[11px]">
          <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          {t.catatanSumber}
        </p>
      </div>

      <div className="space-y-3 border-t pt-4">
        <p className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">
          {t.metrikProxy}
        </p>
        <MeterRow
          label={t.permintaanMenitIni}
          valueText={
            metrics
              ? `${formatAngka(metrics.requestsLastMinute, 0)} / ${formatAngka(limits.requestsPerMinute, 0)}`
              : "—"
          }
          percent={rpmPercent}
          tone={rpmTone}
        />
        <MeterRow
          label={t.aktifSekarang}
          valueText={
            metrics
              ? `${formatAngka(metrics.activeRequests, 0)} / ${formatAngka(limits.parallelRequests, 0)}`
              : "—"
          }
          percent={parallelPercent}
          tone={parallelTone}
        />
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg border p-2">
            <p className="text-muted-foreground text-[10px]">{t.totalPermintaan}</p>
            <p className="font-semibold tabular-nums">
              {metrics ? formatAngka(metrics.totalRequests, 0) : "—"}
            </p>
          </div>
          <div className="rounded-lg border p-2">
            <p className="text-muted-foreground text-[10px]">{t.totalError}</p>
            <p className="font-semibold tabular-nums">
              {metrics ? formatAngka(metrics.totalErrors, 0) : "—"}
            </p>
          </div>
        </div>
        {metrics?.lastRateLimit ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-700 dark:text-amber-300">
            <p className="flex items-center gap-1.5 font-semibold">
              <TriangleAlert className="size-3.5" aria-hidden="true" />
              {t.rateLimitTerakhir}: HTTP 429
            </p>
            <p className="mt-0.5 tabular-nums">
              {formatWaktuWib(new Date(metrics.lastRateLimit.at))} · {t.retryAfter}:{" "}
              {metrics.lastRateLimit.retryAfter ?? "—"}
            </p>
            <p className="mt-0.5 break-words">{metrics.lastRateLimit.message}</p>
          </div>
        ) : (
          <p className="text-muted-foreground text-[11px]">
            {t.rateLimitTerakhir}: {t.belumAda429}
          </p>
        )}
      </div>

      <div className="space-y-3 border-t pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-semibold tracking-wide uppercase">
            <Activity className="size-3.5" aria-hidden="true" />
            {t.sesiBrowser}
          </p>
          <Button type="button" variant="ghost" size="xs" onClick={onResetSession}>
            <RotateCcw className="size-3" aria-hidden="true" />
            {t.resetSesi}
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg border p-2">
            <p className="text-muted-foreground text-[10px]">{t.sesiPrompt}</p>
            <p className="font-semibold tabular-nums">
              {formatAngka(sessionUsage.prompt, 0)} {t.token}
            </p>
          </div>
          <div className="rounded-lg border p-2">
            <p className="text-muted-foreground text-[10px]">{t.sesiCompletion}</p>
            <p className="font-semibold tabular-nums">
              {formatAngka(sessionUsage.completion, 0)} {t.token}
            </p>
          </div>
          <div className="rounded-lg border p-2">
            <p className="text-muted-foreground text-[10px]">{t.sesiReasoning}</p>
            <p className="font-semibold tabular-nums">
              {formatAngka(sessionUsage.reasoning, 0)} {t.token}
            </p>
          </div>
          <div className="rounded-lg border p-2">
            <p className="text-muted-foreground text-[10px]">{t.sesiTotal}</p>
            <p className="font-semibold tabular-nums">
              {formatAngka(sessionTotal, 0)} {t.token}
            </p>
          </div>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">{t.konteksTerakhir}</span>
            <span className="font-semibold tabular-nums">
              {lastPromptTokens !== null
                ? `${formatAngka(lastPromptTokens, 0)} / ${formatAngka(limits.contextWindow, 0)}`
                : "—"}
            </span>
          </div>
          <div className="bg-muted h-1.5 overflow-hidden rounded-full">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                contextTone === "emerald"
                  ? "bg-emerald-500"
                  : contextTone === "amber"
                    ? "bg-amber-500"
                    : "bg-rose-500",
              )}
              style={{ width: `${Math.min(100, Math.max(0, contextPercent))}%` }}
            />
          </div>
          <p className="text-muted-foreground text-[10px] tabular-nums">
            {lastPromptTokens !== null
              ? `${formatAngka(contextPercent, contextPercent < 1 ? 3 : 1)}%`
              : t.konteksCatatan}
          </p>
        </div>
      </div>
    </div>
  );
}
