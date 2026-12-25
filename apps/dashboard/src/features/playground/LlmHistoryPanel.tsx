import { Database, Loader2, Trash2 } from "lucide-react";
import { Panel } from "@/components/shared/Panel";
import { Button } from "@/components/ui/button";
import { teks } from "@/i18n/teks";
import { formatAngka, formatWaktuWib } from "@/lib/format";

type LlmHistoryPanelProps = {
  conversationId: string | null;
  title: string | null;
  messageCount: number;
  savedAt: number | null;
  saving: boolean;
  loading: boolean;
  error: string | null;
  onDelete: () => void;
};

export function LlmHistoryPanel({
  conversationId,
  title,
  messageCount,
  savedAt,
  saving,
  loading,
  error,
  onDelete,
}: LlmHistoryPanelProps) {
  const t = teks.playground.history;

  return (
    <Panel title={t.judul} description={t.deskripsi} icon={Database} tone="emerald">
      <div className="space-y-4">
        <dl className="grid gap-2 text-xs">
          <div className="flex items-start justify-between gap-3">
            <dt className="text-muted-foreground shrink-0">{t.judulPercakapan}</dt>
            <dd
              className="max-w-[230px] truncate text-right font-medium"
              title={title ?? undefined}
            >
              {loading ? teks.playground.memuat : (title ?? t.belumAda)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">{t.jumlahPesan}</dt>
            <dd className="font-semibold tabular-nums">{formatAngka(messageCount, 0)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">{t.terakhirDisimpan}</dt>
            <dd className="font-semibold tabular-nums">
              {savedAt ? formatWaktuWib(new Date(savedAt)) : "—"}
            </dd>
          </div>
        </dl>

        {error ? (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] break-words text-rose-700 dark:text-rose-300">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <p className="text-muted-foreground max-w-[220px] text-[11px]">{t.catatanDb}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onDelete}
            disabled={!conversationId || saving || loading}
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="size-3.5" aria-hidden="true" />
            )}
            {t.hapus}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
