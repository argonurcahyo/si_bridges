import {
  Bot,
  Brain,
  Check,
  ChevronDown,
  Copy,
  Gauge,
  Loader2,
  Menu,
  Plus,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LlmLimitsPanel, type SessionUsage } from "@/features/playground/LlmLimitsPanel";
import { LlmSettingsPanel } from "@/features/playground/LlmSettingsPanel";
import { LlmThreadSidebar } from "@/features/playground/LlmThreadSidebar";
import { MarkdownContent } from "@/features/playground/MarkdownContent";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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

function toUiMessage(message: {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning: string | null;
  usage: ChatUsage | null;
  elapsedMs: number | null;
  firstTokenMs: number | null;
  stopped: boolean;
  finishReason: string | null;
  model: string | null;
}): UiMessage {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    reasoning: message.reasoning ?? "",
    usage: message.usage,
    elapsedMs: message.elapsedMs ?? undefined,
    firstTokenMs: message.firstTokenMs,
    stopped: message.stopped,
    finishReason: message.finishReason,
    model: message.model,
  };
}

function mergeUsage(total: ChatUsage | null, next: ChatUsage | null): ChatUsage | null {
  if (!next) return total;
  if (!total) {
    return {
      prompt_tokens: next.prompt_tokens,
      completion_tokens: next.completion_tokens,
      total_tokens: next.total_tokens,
      completion_tokens_details: next.completion_tokens_details,
    };
  }
  const promptTokens = (total.prompt_tokens ?? 0) + (next.prompt_tokens ?? 0);
  const completionTokens = (total.completion_tokens ?? 0) + (next.completion_tokens ?? 0);
  const reasoningTokens =
    (total.completion_tokens_details?.reasoning_tokens ?? 0) +
    (next.completion_tokens_details?.reasoning_tokens ?? 0);
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: (total.total_tokens ?? 0) + (next.total_tokens ?? 0),
    completion_tokens_details: { reasoning_tokens: reasoningTokens },
  };
}

const AUTO_CONTINUE_MAX = 2;
const CONTINUE_INSTRUCTION =
  "Continue your previous answer exactly from where it stopped. Do not repeat any text already written. " +
  "Do not add an introduction. If you were in the middle of a sentence, list, table, or code block, " +
  "continue seamlessly from the exact point.";

export function LlmPlaygroundPage() {
  const t = teks.playground;
  const [meta, setMeta] = useState<LlmMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const initialCheckRef = useRef(false);

  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [autoContinueStep, setAutoContinueStep] = useState(0);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>("low");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [maxTokens, setMaxTokens] = useState(4096);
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

  const [mobileThreadsOpen, setMobileThreadsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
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
          const loadedMessages = conversation.messages.map(toUiMessage);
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

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
  }, [input]);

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
            finishReason: message.finishReason ?? null,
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

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || loading) return;

    setChatError(null);
    if (overrideText === undefined) setInput("");

    const modeAtSend = thinkingMode;
    const messagesAtStart = messages;
    const version = sessionVersionRef.current;
    let messagesToSave: UiMessage[] | null = null;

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
    setStreamingMessageId(assistantId);
    setAutoContinueStep(0);
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = performance.now();

    let conversationForCall = conversation;
    let accumulatedContent = "";
    let accumulatedReasoning = "";
    let accumulatedUsage: ChatUsage | null = null;
    let accumulatedElapsedMs = 0;
    let firstTokenMs: number | null = null;
    let lastFinishReason: string | null = null;
    let lastModel: string | null = null;
    let lastPromptTokensFromCall: number | null = null;

    try {
      for (let attempt = 0; attempt <= AUTO_CONTINUE_MAX; attempt += 1) {
        if (controller.signal.aborted) break;
        if (attempt > 0) setAutoContinueStep(attempt);
        const attemptResult = await streamChat({
          messages: conversationForCall,
          thinkingMode: modeAtSend,
          temperature,
          topP,
          topK,
          presencePenalty,
          maxTokens,
          signal: controller.signal,
          onDelta: (delta) => {
            accumulatedContent += delta.content ?? "";
            accumulatedReasoning += delta.reasoning ?? "";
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

        accumulatedUsage = mergeUsage(accumulatedUsage, attemptResult.usage);
        accumulatedElapsedMs += attemptResult.elapsedMs;
        if (attempt === 0 && attemptResult.firstTokenMs !== null) {
          firstTokenMs = attemptResult.firstTokenMs;
        }
        if (attemptResult.usage?.prompt_tokens) {
          lastPromptTokensFromCall = attemptResult.usage.prompt_tokens;
        }
        lastFinishReason = attemptResult.finishReason;
        lastModel = attemptResult.model ?? lastModel;

        const canContinue =
          attemptResult.finishReason === "length" &&
          attempt < AUTO_CONTINUE_MAX &&
          accumulatedContent.trim().length > 0;
        if (!canContinue) break;

        conversationForCall = [
          ...conversationForCall,
          { role: "assistant" as const, content: accumulatedContent },
          { role: "user" as const, content: CONTINUE_INSTRUCTION },
        ];
      }

      const finalAssistant: UiMessage = {
        id: assistantId,
        role: "assistant",
        content: accumulatedContent,
        reasoning: accumulatedReasoning,
        usage: accumulatedUsage,
        elapsedMs: accumulatedElapsedMs || performance.now() - startedAt,
        firstTokenMs,
        finishReason: lastFinishReason,
        model: lastModel,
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

      if (accumulatedUsage) {
        const promptTokens = accumulatedUsage.prompt_tokens ?? 0;
        const completionTokens = accumulatedUsage.completion_tokens ?? 0;
        const reasoningTokens = accumulatedUsage.completion_tokens_details?.reasoning_tokens ?? 0;
        const totalTokens = accumulatedUsage.total_tokens ?? promptTokens + completionTokens;
        if (lastPromptTokensFromCall && lastPromptTokensFromCall > 0) {
          setLastPromptTokens(lastPromptTokensFromCall);
        }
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
        const elapsedMs = accumulatedElapsedMs || performance.now() - startedAt;
        const stoppedAssistant: UiMessage = {
          id: assistantId,
          role: "assistant",
          content: accumulatedContent,
          reasoning: accumulatedReasoning,
          stopped: true,
          elapsedMs,
          finishReason: lastFinishReason,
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
        const elapsedMs = accumulatedElapsedMs || performance.now() - startedAt;
        const message = error instanceof Error ? error.message : String(error);
        const partialAssistant: UiMessage | null =
          accumulatedContent || accumulatedReasoning
            ? {
                id: assistantId,
                role: "assistant",
                content: accumulatedContent,
                reasoning: accumulatedReasoning,
                elapsedMs,
                finishReason: lastFinishReason,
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
      setAutoContinueStep(0);
      if (abortRef.current === controller) {
        setLoading(false);
        setStreamingMessageId(null);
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
    setStreamingMessageId(null);
    setAutoContinueStep(0);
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
    setMobileThreadsOpen(false);
  };

  const handleSelectThread = async (id: string) => {
    if (id === conversationIdRef.current) {
      setMobileThreadsOpen(false);
      return;
    }
    if (historyLoading) return;
    cancelActiveRun();
    setMobileThreadsOpen(false);
    conversationIdRef.current = id;
    setConversationId(id);
    setHistoryLoading(true);
    setChatError(null);
    try {
      const conversation = await fetchConversation(id);
      const loadedMessages = conversation.messages.map(toUiMessage);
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
  const activeTitle = conversations.find((item) => item.id === conversationId)?.title ?? null;
  const modelName = meta?.model ?? "qwen4-35b-a3b";

  return (
    <div className="flex h-full min-h-0">
      <aside className="border-border/60 bg-card/40 hidden w-72 shrink-0 border-r backdrop-blur lg:flex lg:flex-col">
        <LlmThreadSidebar
          conversations={conversations}
          activeId={conversationId}
          loading={historyLoading}
          saving={historySaving}
          error={historyError}
          onNew={handleNewThread}
          onSelect={(id) => void handleSelectThread(id)}
          onDelete={(id) => void handleDeleteThread(id)}
        />
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="border-border/60 bg-background/70 flex shrink-0 items-center gap-2 border-b px-3 py-2.5 backdrop-blur sm:px-4">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileThreadsOpen(true)}
            aria-label={t.chat.bukaDaftar}
          >
            <Menu className="size-5" aria-hidden="true" />
          </Button>

          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold">{activeTitle ?? t.chat.judulBaru}</h1>
            <p className="text-muted-foreground flex items-center gap-1.5 truncate text-[11px]">
              <span className={cn("size-1.5 shrink-0 rounded-full", statusDotClass)} />
              <span className="truncate">
                {statusLabel} · {modelName}
                {historySaving ? ` · ${t.history.menyimpan}` : null}
              </span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSettingsOpen(true)}
              aria-label={t.pengaturan.judul}
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              <span className="hidden md:inline">{t.pengaturan.judul}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setLimitsOpen(true)}
              aria-label={t.limit.judul}
            >
              <Gauge className="size-4" aria-hidden="true" />
              <span className="hidden md:inline">{t.limit.judul}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleNewThread}
              aria-label={t.history.threadBaru}
              title={t.history.threadBaru}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span className="hidden xl:inline">{t.history.threadBaru}</span>
            </Button>
          </div>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-6 sm:px-6">
            {messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-5 py-10 text-center">
                <span className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-cyan-400 to-sky-600 text-white shadow-lg shadow-sky-500/25">
                  <Sparkles className="size-6" aria-hidden="true" />
                </span>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-semibold tracking-tight">{t.chat.kosongJudul}</h2>
                  <p className="text-muted-foreground mx-auto max-w-md text-sm">{t.chat.kosong}</p>
                </div>
                <div className="grid w-full max-w-xl gap-2 pt-1 sm:grid-cols-3">
                  {SUGGESTION_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => void handleSend(t.chat[key])}
                      disabled={loading}
                      className="bg-card hover:border-primary/40 hover:bg-muted/50 rounded-xl border px-3 py-3 text-left text-xs leading-snug transition-colors disabled:opacity-50"
                    >
                      {t.chat[key]}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-7">
                {messages.map((message) => {
                  const isUser = message.role === "user";
                  const reasoning = (message.reasoning ?? "").trim();
                  const hasReasoning = showReasoning && Boolean(reasoning);
                  const reasoningTokens =
                    message.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
                  const waiting = !isUser && loading && !message.content && !reasoning;
                  const streamingReasoning =
                    showReasoning && loading && !message.content && Boolean(reasoning);

                  if (isUser) {
                    return (
                      <div key={message.id} className="flex justify-end">
                        <div className="bg-primary text-primary-foreground max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap shadow-sm">
                          {message.content}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={message.id} className="flex gap-3">
                      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-sm">
                        <Bot className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1 space-y-2">
                        {streamingReasoning ? (
                          <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-3">
                            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-violet-600 dark:text-violet-300">
                              <Brain className="size-3.5" aria-hidden="true" />
                              {t.chat.reasoning}
                            </p>
                            <p className="text-muted-foreground max-h-44 overflow-y-auto font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap">
                              {reasoning}
                            </p>
                          </div>
                        ) : hasReasoning && showReasoning ? (
                          <details className="group border-border/70 bg-muted/30 rounded-xl border text-xs">
                            <summary className="text-muted-foreground flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 font-medium select-none">
                              <Brain className="size-3.5 text-violet-500" aria-hidden="true" />
                              {t.chat.reasoning}
                              {reasoningTokens > 0 ? (
                                <span className="text-[10px] font-normal opacity-70">
                                  · {formatAngka(reasoningTokens, 0)} {t.limit.token}
                                </span>
                              ) : null}
                              <ChevronDown
                                className="ml-auto size-3.5 transition-transform group-open:rotate-180"
                                aria-hidden="true"
                              />
                            </summary>
                            <p className="text-muted-foreground max-h-56 overflow-y-auto border-t px-3 py-2.5 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap">
                              {reasoning}
                            </p>
                          </details>
                        ) : null}

                        {message.content ? (
                          <MarkdownContent>{message.content}</MarkdownContent>
                        ) : waiting ? (
                          <div
                            className="flex items-center gap-1 py-2"
                            aria-label={t.chat.menunggu}
                          >
                            <span className="bg-muted-foreground size-1.5 animate-bounce rounded-full [animation-delay:0ms]" />
                            <span className="bg-muted-foreground size-1.5 animate-bounce rounded-full [animation-delay:150ms]" />
                            <span className="bg-muted-foreground size-1.5 animate-bounce rounded-full [animation-delay:300ms]" />
                          </div>
                        ) : message.stopped ? (
                          <p className="text-muted-foreground text-xs italic">
                            {t.chat.dihentikan}
                          </p>
                        ) : null}

                        {message.content ||
                        message.usage ||
                        message.elapsedMs !== undefined ||
                        message.stopped ||
                        message.finishReason ||
                        (message.id === streamingMessageId && autoContinueStep > 0) ? (
                          <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[10px] tabular-nums">
                            {message.usage ? (
                              <span>
                                {t.chat.tokenPrompt}{" "}
                                {formatAngka(message.usage.prompt_tokens ?? 0, 0)} ·{" "}
                                {t.chat.tokenCompletion}{" "}
                                {formatAngka(message.usage.completion_tokens ?? 0, 0)} ·{" "}
                                {t.chat.tokenReasoning} {formatAngka(reasoningTokens, 0)} ·{" "}
                                {t.chat.tokenTotal}{" "}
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
                            {!message.stopped &&
                            message.id === streamingMessageId &&
                            autoContinueStep > 0 ? (
                              <span className="inline-flex items-center gap-1 font-medium text-violet-600 dark:text-violet-300">
                                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                                {t.chat.melanjutkanOtomatis} ({autoContinueStep}/{AUTO_CONTINUE_MAX}
                                )
                              </span>
                            ) : null}
                            {!message.stopped && message.finishReason === "length" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">
                                <TriangleAlert className="size-3" aria-hidden="true" />
                                {t.chat.terpotong}
                              </span>
                            ) : null}
                            {!message.stopped && message.finishReason === "stop" ? (
                              <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                                <Check className="size-3" aria-hidden="true" />
                                {t.chat.lengkap}
                              </span>
                            ) : null}
                            {message.content ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                onClick={() => void handleCopy(message.id, message.content)}
                                aria-label={t.chat.salin}
                                title={copiedId === message.id ? t.chat.tersalin : t.chat.salin}
                                className="ml-auto"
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
                })}
              </div>
            )}
          </div>
        </div>

        {chatError ? (
          <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-2 sm:px-6">
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold">{t.chat.galat}</p>
                <p className="break-words">{chatError}</p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="border-border/60 bg-background/80 shrink-0 border-t px-3 py-3 backdrop-blur sm:px-6">
          <div className="mx-auto w-full max-w-3xl space-y-1.5">
            <div className="bg-card focus-within:border-primary/50 focus-within:ring-primary/15 rounded-2xl border p-2 shadow-sm transition focus-within:ring-2">
              <Textarea
                ref={textareaRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={t.chat.placeholder}
                rows={1}
                className="max-h-48 min-h-0 resize-none border-0 bg-transparent px-2 py-1.5 text-sm shadow-none focus-visible:ring-0"
                aria-label={t.chat.placeholder}
              />
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-[11px]">
                  <Badge variant="secondary" className="font-normal">
                    {t.pengaturan.thinking}: {thinkingMode}
                  </Badge>
                  <span className="hidden truncate sm:inline">{t.chat.enterHint}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {loading ? (
                    <Button type="button" variant="secondary" size="sm" onClick={handleStop}>
                      <Square className="size-3.5" aria-hidden="true" />
                      {t.chat.hentikan}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleSend()}
                      disabled={!input.trim()}
                    >
                      <Send className="size-3.5" aria-hidden="true" />
                      {t.chat.kirim}
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="text-muted-foreground flex items-center justify-between gap-2 px-1 text-[10px]">
              <span className="truncate">{t.footer}</span>
              <div className="flex shrink-0 items-center gap-2">
                {loading ? (
                  <span className="flex items-center gap-1">
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    {t.chat.menunggu}
                  </span>
                ) : historySaving ? (
                  <span className="flex items-center gap-1">
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    {t.history.menyimpan}
                  </span>
                ) : historySavedAt ? (
                  <span className="tabular-nums">
                    {t.history.tersimpanOtomatis} {formatWaktuWib(new Date(historySavedAt))}
                  </span>
                ) : null}
                {conversationId ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => void handleClear()}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                    {t.chat.bersihkan}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </section>

      <Sheet open={mobileThreadsOpen} onOpenChange={setMobileThreadsOpen}>
        <SheetContent
          side="left"
          className="w-80 max-w-[85vw] p-0 sm:max-w-sm"
          showCloseButton={false}
        >
          <LlmThreadSidebar
            conversations={conversations}
            activeId={conversationId}
            loading={historyLoading}
            saving={historySaving}
            error={historyError}
            onNew={handleNewThread}
            onSelect={(id) => void handleSelectThread(id)}
            onDelete={(id) => void handleDeleteThread(id)}
          />
        </SheetContent>
      </Sheet>

      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader className="pr-10">
            <SheetTitle>{t.pengaturan.judul}</SheetTitle>
            <SheetDescription>{t.pengaturan.deskripsi}</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">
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
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={limitsOpen} onOpenChange={setLimitsOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader className="pr-10">
            <SheetTitle>{t.limit.judul}</SheetTitle>
            <SheetDescription>{t.limit.deskripsi}</SheetDescription>
          </SheetHeader>
          <div className="space-y-5 px-4 pb-6">
            <div className="space-y-2 rounded-xl border p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold">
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
              <dl className="grid gap-1">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">{t.model}</dt>
                  <dd className="font-mono">{modelName}</dd>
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
            </div>

            <LlmLimitsPanel
              meta={meta}
              sessionUsage={sessionUsage}
              lastPromptTokens={lastPromptTokens}
              onResetSession={handleResetSession}
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
