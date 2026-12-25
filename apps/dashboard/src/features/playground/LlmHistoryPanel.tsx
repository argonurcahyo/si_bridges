import { Database, Loader2, Plus, Trash2 } from "lucide-react";
import { Panel } from "@/components/shared/Panel";
import { Button } from "@/components/ui/button";
import { teks } from "@/i18n/teks";
import { formatAngka, formatWaktuWib } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { HistoryConversationSummary } from "@/services/llmPlaygroundService";

type LlmHistoryPanelProps = {
  conversations: HistoryConversationSummary[];
  activeId: string | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
};

export function LlmHistoryPanel({
  conversations,
  activeId,
  loading,
  saving,
  error,
  onNew,
  onSelect,
  onDelete,
}: LlmHistoryPanelProps) {
  const t = teks.playground.history;

  return (
    <Panel title={t.judul} description={t.deskripsi} icon={Database} tone="emerald">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">
            {t.daftarThread} ({conversations.length})
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onNew}
            disabled={saving || loading}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            {t.threadBaru}
          </Button>
        </div>

        {loading ? (
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {teks.playground.memuat}
          </p>
        ) : conversations.length === 0 ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-3 text-xs">
            {t.kosong}
          </p>
        ) : (
          <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {conversations.map((conversation) => {
              const active = conversation.id === activeId;
              return (
                <li
                  key={conversation.id}
                  className={cn(
                    "flex items-center gap-1 rounded-lg border p-1 transition-colors",
                    active
                      ? "border-emerald-500/40 bg-emerald-500/10"
                      : "hover:bg-muted/50 border-transparent",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(conversation.id)}
                    aria-current={active ? "true" : undefined}
                    className="min-w-0 flex-1 cursor-pointer px-2 py-1.5 text-left"
                  >
                    <span className="block truncate text-xs font-medium">{conversation.title}</span>
                    <span className="text-muted-foreground block text-[10px] tabular-nums">
                      {formatAngka(conversation.messageCount, 0)} {t.pesan} ·{" "}
                      {formatWaktuWib(new Date(conversation.updatedAt))}
                      {active ? ` · ${t.aktif}` : ""}
                    </span>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => onDelete(conversation.id)}
                    disabled={saving}
                    aria-label={`${t.hapusThread}: ${conversation.title}`}
                    title={t.hapusThread}
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        {error ? (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] break-words text-rose-700 dark:text-rose-300">
            {error}
          </p>
        ) : null}

        <p className="text-muted-foreground border-t pt-3 text-[11px]">{t.catatanDb}</p>
      </div>
    </Panel>
  );
}
