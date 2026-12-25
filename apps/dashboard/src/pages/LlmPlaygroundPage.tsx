import {
  Bot,
  Brain,
  Check,
  Copy,
  Database,
  Gauge,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  User,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LlmHistoryPanel } from "@/features/playground/LlmHistoryPanel";
import { LlmLimitsPanel, type SessionUsage } from "@/features/playground/LlmLimitsPanel";
import { LlmSettingsPanel } from "@/features/playground/LlmSettingsPanel";
import { MarkdownContent } from "@/features/playground/MarkdownContent";
import { Panel } from "@/components/shared/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { teks } from "@/i18n/teks";
import { formatAngka, formatWaktuWib } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  deleteConversationHistory,
  fetchConversation,
  fetchConversationList,
  fetchLatestConversation,
  fetchLlmMeta,
  saveConversationHistory,
  streamChat,
  type ChatUsage,
  type HistoryConversationSummary,
  type LlmConversationMessage,
  type LlmMeta,
  type ThinkingMode,
} from "@/services/llmPlaygroundService";

type UiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  usage?: ChatUsage | null;
  elapsedMs?: number;
  firstTokenMs?: number | null;
  finishReason?: string | null;
  stopped?: boolean;
  model?: string | null;
};

const EMPTY_SESSION: SessionUsage = {
  prompt: 0,
  completion: 0,
  reasoning: 0,
  total: 0,
  requests: 0,
};

const SUGGESTION_KEYS = ["prompt1", "prompt2", "prompt3"] as const;

function isAbortError(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof Error && error.name === "AbortError");
}

export function LlmPlaygroundPage() {
  const t = teks.playground;
  const [meta, setMeta] = useState<LlmMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const initialCheckRef = useRef(false);

  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>("low");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [maxTokens, setMaxTokens] = useState(1024);
  const [temperature, setTemperature] = useState(1);
  const [topP, setTopP] = useState(0.95);
  const [topK, setTopK] = useState(20);
  const [presencePenalty, setPresencePenalty] = useState(0);
  const [showReasoning, setShowReasoning] = useState(true);

  const [sessionUsage, setSessionUsage] = useState<SessionUsage>(EMPTY_SESSION);
  const [lastPromptTokens, setLastPromptTokens] = useState<number | null>(null);

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historySavedAt, setHistorySavedAt] = useState<number | null>(null);
  const [historySaving, setHistorySaving] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<HistoryConversationSummary[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const conversationIdRef = useRef<string | null>(null);
  const messagesRef = useRef<UiMessage[]>([]);
  const sessionVersionRef = useRef(0);

  const loadMeta = useCallback(async (refresh = false) => {
    if (refresh) setChecking(true);
    try {
      const nextMeta = await fetchLlmMeta(refresh);
      setMeta(nextMeta);
      setMetaError(null);
    } catch (error) {
      setMetaError(error instanceof Error ? error.message : String(error));
    } finally {
      if (refresh) setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!initialCheckRef.current) {
      initialCheckRef.current = true;
      void loadMeta(true);
    }
    const timer = window.setInterval(() => {
      void loadMeta(false);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadMeta]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const refreshConversationList = useCallback(async () => {
    try {
      const list = await fetchConversationList();
      setConversations(list);
      return list;
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : String(error));
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [conversation, list] = await Promise.all([
          fetchLatestConversation(),
          fetchConversationList(),
        ]);
        if (cancelled) return;
        setConversations(list);
        if (conversation && conversation.messages.length > 0 && messagesRef.current.length === 0) {
          const loadedMessages: UiMessage[] = conversation.messages.map((message) => ({
            id: message.id,
            role: message.role,
            content: message.content,
            reasoning: message.reasoning ?? "",
            usage: message.usage,
            elapsedMs: message.elapsedMs ?? undefined,
            firstTokenMs: message.firstTokenMs,
            stopped: message.stopped,
            model: message.model,
          }));
          messagesRef.current = loadedMessages;
          conversationIdRef.current = conversation.id;
          setMessages(loadedMessages);
          setConversationId(conversation.id);
          setHistorySavedAt(conversation.updatedAt);
        }
      } catch (error) {
        if (!cancelled) {
          setHistoryError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, loading]);

  const applyRecommended = useCallback((mode: ThinkingMode) => {
    if (mode === "off") {
      setTemperature(0.7);
      setTopP(0.8);
      setPresencePenalty(1.5);
    } else {
      setTemperature(1);
      setTopP(0.95);
      setPresencePenalty(0);
    }
    setTopK(20);
  }, []);

  const handleThinkingModeChange = (mode: ThinkingMode) => {
    setThinkingMode(mode);
    applyRecommended(mode);
  };

  const persistConversation = useCallback(
    async (nextMessages: UiMessage[], mode: ThinkingMode) => {
      if (nextMessages.length === 0) return;
      setHistorySaving(true);
      try {
        const result = await saveConversationHistory(
          conversationIdRef.current,
          nextMessages.map((message) => ({
            id: message.id,
            role: message.role,
            content: message.content,
            reasoning: message.reasoning,
            usage: message.usage ?? null,
            model: message.model,
            thinkingMode: mode,
            elapsedMs: message.elapsedMs,
            firstTokenMs: message.firstTokenMs,
            stopped: message.stopped,
          })),
          mode,
        );
        conversationIdRef.current = result.conversationId;
        setConversationId(result.conversationId);
        setHistorySavedAt(result.updatedAt);
        setHistoryError(null);
        void refreshConversationList();
      } catch (error) {
        setHistoryError(error instanceof Error ? error.message : String(error));
      } finally {
        setHistorySaving(false);
      }
    },
    [refreshConversationList],
  );

  const handleSend = async () => {
    const text = input.trim();
    if (!text || loading) return;

    setChatError(null);
    setInput("");

    const modeAtSend = thinkingMode;
    const messagesAtStart = messages;
    const version = sessionVersionRef.current;
    let messagesToSave: UiMessage[] | null = null;
    let localContent = "";
    let localReasoning = "";

    const timestamp = Date.now();
    const userMessage: UiMessage = {
      id: `user-${timestamp}`,
      role: "user",
      content: text,
    };
    const conversation: LlmConversationMessage[] = [
      ...(systemPrompt.trim() ? [{ role: "system" as const, content: systemPrompt.trim() }] : []),
      ...messages
        .filter((message) => message.content.trim().length > 0)
        .map((message) => ({ role: message.role, content: message.content })),
      { role: "user", content: text },
    ];

    const assistantId = `assistant-${timestamp}`;
    const assistantPlaceholder: UiMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      reasoning: "",
    };

    setMessages((previous) => [...previous, userMessage, assistantPlaceholder]);
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = performance.now();

    try {
      const result = await streamChat({
        messages: conversation,
        thinkingMode: modeAtSend,
        temperature,
        topP,
        topK,
        presencePenalty,
        maxTokens,
        signal: controller.signal,
        onDelta: (delta) => {
          localContent += delta.content ?? "";
          localReasoning += delta.reasoning ?? "";
          setMessages((previous) =>
            previous.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    content: message.content + (delta.content ?? ""),
                    reasoning: (message.reasoning ?? "") + (delta.reasoning ?? ""),
                  }
                : message,
            ),
          );
        },
      });

      const finalAssistant: UiMessage = {
        id: assistantId,
        role: "assistant",
        content: result.content || localContent,
        reasoning: result.reasoning || localReasoning,
        usage: result.usage,
        elapsedMs: result.elapsedMs,
        firstTokenMs: result.firstTokenMs,
        finishReason: result.finishReason,
        model: result.model,
      };
      messagesToSave = [...messagesAtStart, userMessage, finalAssistant];

      setMessages((previous) =>
        previous.map((message) =>
          message.id === assistantId
            ? {
                ...message,
                content: finalAssistant.content,
                reasoning: finalAssistant.reasoning,
                usage: finalAssistant.usage,
                elapsedMs: finalAssistant.elapsedMs,
                firstTokenMs: finalAssistant.firstTokenMs,
                finishReason: finalAssistant.finishReason,
                model: finalAssistant.model,
              }
            : message,
        ),
      );

      if (result.usage) {
        const promptTokens = result.usage.prompt_tokens ?? 0;
        const completionTokens = result.usage.completion_tokens ?? 0;
        const reasoningTokens = result.usage.completion_tokens_details?.reasoning_tokens ?? 0;
        const totalTokens = result.usage.total_tokens ?? promptTokens + completionTokens;
        if (promptTokens > 0) setLastPromptTokens(promptTokens);
        setSessionUsage((previous) => ({
          prompt: previous.prompt + promptTokens,
          completion: previous.completion + completionTokens,
          reasoning: previous.reasoning + reasoningTokens,
          total: previous.total + totalTokens,
          requests: previous.requests + 1,
        }));
      }
    } catch (error) {
      if (isAbortError(error, controller.signal)) {
        const elapsedMs = performance.now() - startedAt;
        const stoppedAssistant: UiMessage = {
          id: assistantId,
          role: "assistant",
          content: localContent,
          reasoning: localReasoning,
          stopped: true,
          elapsedMs,
        };
        messagesToSave = [...messagesAtStart, userMessage, stoppedAssistant];
        setMessages((previous) =>
          previous.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  stopped: true,
                  elapsedMs,
                }
              : message,
          ),
        );
      } else {
        const elapsedMs = performance.now() - startedAt;
        const message = error instanceof Error ? error.message : String(error);
        const partialAssistant: UiMessage | null =
          localContent || localReasoning
            ? {
                id: assistantId,
                role: "assistant",
                content: localContent,
                reasoning: localReasoning,
                elapsedMs,
              }
            : null;
        messagesToSave = partialAssistant
          ? [...messagesAtStart, userMessage, partialAssistant]
          : [...messagesAtStart, userMessage];
        setChatError(message);
        setMessages((previous) => {
          const assistant = previous.find((item) => item.id === assistantId);
          if (assistant && !assistant.content.trim() && !(assistant.reasoning ?? "").trim()) {
            return previous.filter((item) => item.id !== assistantId);
          }
          return previous.map((item) => (item.id === assistantId ? { ...item, elapsedMs } : item));
        });
      }
    } finally {
      if (messagesToSave && sessionVersionRef.current === version) {
        await persistConversation(messagesToSave, modeAtSend);
      }
      if (abortRef.current === controller) {
        setLoading(false);
        abortRef.current = null;
      }
      void loadMeta(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const cancelActiveRun = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    sessionVersionRef.current += 1;
    setLoading(false);
  };

  const handleNewThread = () => {
    cancelActiveRun();
    conversationIdRef.current = null;
    messagesRef.current = [];
    setConversationId(null);
    setMessages([]);
    setChatError(null);
    setHistorySavedAt(null);
    setHistoryError(null);
  };

  const handleSelectThread = async (id: string) => {
    if (id === conversationIdRef.current || historyLoading) return;
    cancelActiveRun();
    conversationIdRef.current = id;
    setConversationId(id);
    setHistoryLoading(true);
    setChatError(null);
    try {
      const conversation = await fetchConversation(id);
      const loadedMessages: UiMessage[] = conversation.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        reasoning: message.reasoning ?? "",
        usage: message.usage,
        elapsedMs: message.elapsedMs ?? undefined,
        firstTokenMs: message.firstTokenMs,
        stopped: message.stopped,
        model: message.model,
      }));
      messagesRef.current = loadedMessages;
      setMessages(loadedMessages);
      setHistorySavedAt(conversation.updatedAt);
      setHistoryError(null);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : String(error));
      void refreshConversationList();
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleDeleteThread = async (id: string) => {
    const deletingActive = id === conversationIdRef.current;
    if (deletingActive) {
      cancelActiveRun();
      conversationIdRef.current = null;
      messagesRef.current = [];
      setConversationId(null);
      setMessages([]);
      setChatError(null);
      setHistorySavedAt(null);
    }
    setHistorySaving(true);
    try {
      await deleteConversationHistory(id);
      setHistoryError(null);
      await refreshConversationList();
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : String(error));
    } finally {
      setHistorySaving(false);
    }
  };

  const handleClear = async () => {
    const currentId = conversationIdRef.current;
    cancelActiveRun();
    if (!currentId) {
      handleNewThread();
      return;
    }
    await handleDeleteThread(currentId);
  };

  const handleResetSession = () => {
    setSessionUsage(EMPTY_SESSION);
    setLastPromptTokens(null);
  };

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1500);
    } catch {
      // clipboard tidak tersedia
    }
  };

  const configured = Boolean(meta?.configured);
  const upstreamOk = configured && meta?.upstream.ok === true;
  const statusLabel = !meta
    ? t.memuat
    : !configured
      ? t.belumTerkonfigurasi
      : meta.upstream.checkedAt === null
        ? t.belumDicek
        : upstreamOk
          ? t.terhubung
          : t.gagalKoneksi;
  const statusError = metaError ?? meta?.upstream.error ?? null;
  const statusDotClass = !meta
    ? "bg-muted-foreground"
    : upstreamOk
      ? "bg-emerald-500"
      : configured && meta.upstream.checkedAt === null
        ? "bg-muted-foreground"
        : "bg-rose-500";

  return (
    <div className="space-y-6 p-4 lg:p-6">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{t.judul}</h1>
            <Badge variant="outline">POC</Badge>
          </div>
          <p className="text-muted-foreground text-sm">{t.subjudul}</p>
          <p className="text-muted-foreground flex items-start gap-1.5 text-xs">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
            {t.catatanKeamanan}
          </p>
        </div>

        <Card size="sm" className="w-full max-w-md">
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <span className={cn("size-2 rounded-full", statusDotClass)} />
                {statusLabel}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadMeta(true)}
                disabled={checking || (meta !== null && !configured)}
              >
                <RefreshCw
                  className={cn("size-3.5", checking && "animate-spin")}
                  aria-hidden="true"
                />
                {checking ? t.memeriksa : t.cekKoneksi}
              </Button>
            </div>
            <dl className="grid gap-1 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{t.model}</dt>
                <dd className="font-mono">{meta?.model ?? "qwen4-35b-a3b"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{t.baseUrl}</dt>
                <dd className="max-w-[230px] truncate font-mono">{meta?.baseUrl ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{t.terakhirDicek}</dt>
                <dd className="tabular-nums">
                  {meta?.upstream.checkedAt
                    ? formatWaktuWib(new Date(meta.upstream.checkedAt))
                    : t.belumDicek}
                </dd>
              </div>
            </dl>
            {statusError ? (
              <p className="text-[11px] break-words text-rose-600 dark:text-rose-400">
                {statusError}
              </p>
            ) : null}
            {upstreamOk ? (
              <p className="text-muted-foreground text-[11px]">
                {t.modelTersedia} · max_model_len{" "}
                {meta?.upstream.currentModelMaxLen
                  ? formatAngka(meta.upstream.currentModelMaxLen, 0)
                  : "—"}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
        <Panel
          title={t.chat.judul}
          description={t.chat.deskripsi}
          icon={MessageSquare}
          tone="cyan"
          className="min-h-[640px]"
        >
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div
              ref={scrollRef}
              className="max-h-[58vh] min-h-[420px] flex-1 space-y-4 overflow-y-auto pr-1"
            >
              {messages.length === 0 ? (
                <div className="flex h-full min-h-[400px] flex-col items-center justify-center gap-4 py-8 text-center">
                  <span className="grid size-14 place-items-center rounded-2xl bg-cyan-500/15 text-cyan-500">
                    <MessageSquare className="size-6" aria-hidden="true" />
                  </span>
                  <p className="text-muted-foreground max-w-sm text-sm">{t.chat.kosong}</p>
                  <div className="space-y-2">
                    <p className="text-muted-foreground flex items-center justify-center gap-1.5 text-xs font-medium">
                      <Sparkles className="size-3.5" aria-hidden="true" />
                      {t.chat.saran}
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {SUGGESTION_KEYS.map((key) => (
                        <Button
                          key={key}
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setInput(t.chat[key])}
                        >
                          {t.chat[key]}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((message) => {
                  const isUser = message.role === "user";
                  const hasReasoning = showReasoning && Boolean((message.reasoning ?? "").trim());
                  const waitingContent =
                    !isUser && loading && !message.content && !message.reasoning;
                  return (
                    <div
                      key={message.id}
                      className={cn("flex", isUser ? "justify-end" : "justify-start")}
                    >
                      <div
                        className={cn(
                          "max-w-[88%] space-y-2 rounded-2xl border px-3 py-2 text-sm shadow-sm",
                          isUser
                            ? "border-primary/20 bg-primary text-primary-foreground"
                            : "bg-card",
                        )}
                      >
                        <div
                          className={cn(
                            "flex items-center gap-1.5 text-[10px] font-semibold tracking-wide uppercase opacity-70",
                            isUser ? "" : "text-muted-foreground",
                          )}
                        >
                          {isUser ? (
                            <User className="size-3" aria-hidden="true" />
                          ) : (
                            <Bot className="size-3" aria-hidden="true" />
                          )}
                          {isUser ? t.chat.kamu : t.chat.asisten}
                        </div>

                        {hasReasoning ? (
                          <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 p-2">
                            <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold tracking-wide text-violet-600 uppercase dark:text-violet-300">
                              <Brain className="size-3" aria-hidden="true" />
                              {t.chat.reasoning}
                            </p>
                            <p className="text-muted-foreground max-h-48 overflow-y-auto font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
                              {message.reasoning}
                            </p>
                          </div>
                        ) : null}

                        {message.content ? (
                          isUser ? (
                            <p className="leading-relaxed break-words whitespace-pre-wrap">
                              {message.content}
                            </p>
                          ) : (
                            <MarkdownContent>{message.content}</MarkdownContent>
                          )
                        ) : isUser ? null : waitingContent || loading ? (
                          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                            {t.chat.menunggu}
                          </p>
                        ) : message.stopped ? (
                          <p className="text-muted-foreground text-xs italic">
                            {t.chat.dihentikan}
                          </p>
                        ) : null}

                        {!isUser &&
                        (message.usage ||
                          message.elapsedMs !== undefined ||
                          message.stopped ||
                          message.model) ? (
                          <div className="text-muted-foreground border-border/50 flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-1 text-[10px] tabular-nums">
                            {message.usage ? (
                              <span>
                                {t.chat.tokenPrompt}{" "}
                                {formatAngka(message.usage.prompt_tokens ?? 0, 0)} ·{" "}
                                {t.chat.tokenCompletion}{" "}
                                {formatAngka(message.usage.completion_tokens ?? 0, 0)} ·{" "}
                                {t.chat.tokenReasoning}{" "}
                                {formatAngka(
                                  message.usage.completion_tokens_details?.reasoning_tokens ?? 0,
                                  0,
                                )}{" "}
                                · {t.chat.tokenTotal}{" "}
                                {formatAngka(message.usage.total_tokens ?? 0, 0)}
                              </span>
                            ) : null}
                            {message.elapsedMs !== undefined ? (
                              <span>{formatAngka(message.elapsedMs / 1000, 2)}s</span>
                            ) : null}
                            {message.firstTokenMs !== null && message.firstTokenMs !== undefined ? (
                              <span>TTFT {formatAngka(message.firstTokenMs / 1000, 2)}s</span>
                            ) : null}
                            {message.stopped ? <span>{t.chat.dihentikan}</span> : null}
                            {message.content ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                className="ml-auto"
                                onClick={() => void handleCopy(message.id, message.content)}
                                aria-label={t.chat.salin}
                                title={copiedId === message.id ? t.chat.tersalin : t.chat.salin}
                              >
                                {copiedId === message.id ? (
                                  <Check className="size-3" aria-hidden="true" />
                                ) : (
                                  <Copy className="size-3" aria-hidden="true" />
                                )}
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {chatError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-300"
              >
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold">{t.chat.galat}</p>
                  <p className="break-words">{chatError}</p>
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5 border-t pt-3">
              <div className="flex items-end gap-2">
                <Textarea
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={t.chat.placeholder}
                  rows={2}
                  className="min-h-16 resize-y"
                  aria-label={t.chat.placeholder}
                />
                {loading ? (
                  <Button type="button" variant="destructive" size="lg" onClick={handleStop}>
                    <Square className="size-4" aria-hidden="true" />
                    {t.chat.hentikan}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="lg"
                    onClick={() => void handleSend()}
                    disabled={!input.trim()}
                  >
                    <Send className="size-4" aria-hidden="true" />
                    {t.chat.kirim}
                  </Button>
                )}
              </div>
              <div className="text-muted-foreground flex items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>{t.chat.enterHint}</span>
                  <span className="flex items-center gap-1">
                    {historySaving ? (
                      <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Database className="size-3" aria-hidden="true" />
                    )}
                    {historySaving
                      ? t.history.menyimpan
                      : historySavedAt
                        ? `${t.history.tersimpanOtomatis} ${formatWaktuWib(new Date(historySavedAt))}`
                        : t.history.belumDisimpan}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void handleClear()}
                  disabled={messages.length === 0 && !loading}
                >
                  <Trash2 className="size-3" aria-hidden="true" />
                  {t.chat.bersihkan}
                </Button>
              </div>
            </div>
          </div>
        </Panel>

        <div className="space-y-6">
          <Panel
            title={t.pengaturan.judul}
            description={t.pengaturan.deskripsi}
            icon={Sparkles}
            tone="violet"
          >
            <LlmSettingsPanel
              thinkingMode={thinkingMode}
              onThinkingModeChange={handleThinkingModeChange}
              systemPrompt={systemPrompt}
              onSystemPromptChange={setSystemPrompt}
              maxTokens={maxTokens}
              onMaxTokensChange={setMaxTokens}
              temperature={temperature}
              onTemperatureChange={setTemperature}
              topP={topP}
              onTopPChange={setTopP}
              topK={topK}
              onTopKChange={setTopK}
              presencePenalty={presencePenalty}
              onPresencePenaltyChange={setPresencePenalty}
              showReasoning={showReasoning}
              onShowReasoningChange={setShowReasoning}
              onApplyRecommended={() => applyRecommended(thinkingMode)}
            />
          </Panel>

          <Panel title={t.limit.judul} description={t.limit.deskripsi} icon={Gauge} tone="sky">
            <LlmLimitsPanel
              meta={meta}
              sessionUsage={sessionUsage}
              lastPromptTokens={lastPromptTokens}
              onResetSession={handleResetSession}
            />
          </Panel>

          <LlmHistoryPanel
            conversations={conversations}
            activeId={conversationId}
            loading={historyLoading}
            saving={historySaving}
            error={historyError}
            onNew={handleNewThread}
            onSelect={(id) => void handleSelectThread(id)}
            onDelete={(id) => void handleDeleteThread(id)}
          />
        </div>
      </div>

      <p className="text-muted-foreground text-center text-xs">{t.footer}</p>
    </div>
  );
}
