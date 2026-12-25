import { MessageSquare, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { bahasaAktif, teks } from "@/i18n/teks";
import { formatAngka, formatWaktuWib } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { HistoryConversationSummary } from "@/services/llmPlaygroundService";

type LlmThreadSidebarProps = {
  conversations: HistoryConversationSummary[];
  activeId: string | null;
  loading: boolean;
  saving: boolean;
  error?: string | null;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
};

function formatThreadTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return formatWaktuWib(date);
  return new Intl.DateTimeFormat(bahasaAktif === "id" ? "id-ID" : "en-US", {
    day: "numeric",
    month: "short",
  }).format(date);
}

export function LlmThreadSidebar({
  conversations,
  activeId,
  loading,
  saving,
  error,
  onNew,
  onSelect,
  onDelete,
}: LlmThreadSidebarProps) {
  const t = teks.playground;

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="flex items-center gap-2.5 px-4 py-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-sky-600 text-white shadow-md shadow-sky-500/25">
          <MessageSquare className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-semibold">{t.judul}</p>
          <p className="text-muted-foreground truncate text-[11px]">qwen4-35b-a3b</p>
        </div>
      </div>

      <div className="px-3 pb-2">
        <Button
          type="button"
          className="w-full justify-start gap-2"
          size="sm"
          onClick={onNew}
          disabled={saving}
        >
          <Plus className="size-4" aria-hidden="true" />
          {t.history.threadBaru}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <p className="text-muted-foreground px-2 pt-2 pb-1 text-[10px] font-semibold tracking-wide uppercase">
          {t.history.daftarThread} ({conversations.length})
        </p>

        {loading ? (
          <div className="space-y-1.5 px-2 py-1">
            <div className="bg-muted h-11 animate-pulse rounded-lg" />
            <div className="bg-muted h-11 animate-pulse rounded-lg" />
            <div className="bg-muted h-11 animate-pulse rounded-lg" />
          </div>
        ) : conversations.length === 0 ? (
          <p className="text-muted-foreground px-2 py-3 text-[11px] leading-relaxed">
            {t.history.kosong}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {conversations.map((conversation) => {
              const active = conversation.id === activeId;
              return (
                <li key={conversation.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onSelect(conversation.id)}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "w-full cursor-pointer rounded-lg px-2.5 py-2 pr-8 text-left transition-colors",
                      active
                        ? "bg-primary/10 text-foreground ring-primary/20 ring-1"
                        : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          active ? "bg-primary" : "bg-muted-foreground/40",
                        )}
                      />
                      <span className="truncate text-[13px] font-medium">{conversation.title}</span>
                    </span>
                    <span className="mt-0.5 block pl-3.5 text-[10px] tabular-nums opacity-70">
                      {formatAngka(conversation.messageCount, 0)} {t.history.pesan} ·{" "}
                      {formatThreadTime(conversation.updatedAt)}
                    </span>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => onDelete(conversation.id)}
                    disabled={saving}
                    aria-label={`${t.history.hapusThread}: ${conversation.title}`}
                    title={t.history.hapusThread}
                    className={cn(
                      "text-muted-foreground hover:text-destructive absolute top-1/2 right-1.5 -translate-y-1/2 transition-opacity",
                      active
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                    )}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-border/60 space-y-1.5 border-t px-4 py-2.5">
        {error ? (
          <p className="rounded-md border border-rose-500/30 bg-rose-500/10 p-1.5 text-[10px] break-words text-rose-700 dark:text-rose-300">
            {error}
          </p>
        ) : null}
        <p className="text-muted-foreground text-[10px] leading-snug">{t.history.catatanDb}</p>
      </div>
    </div>
  );
}
