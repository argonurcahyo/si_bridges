export type ThinkingMode = "off" | "low" | "high" | "xhigh";

export type ChatUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number | null } | null;
};

export type LlmLimits = {
  contextWindow: number;
  requestsPerMinute: number;
  parallelRequests: number;
  monthlyTokens: null;
};

export type LlmRateLimitInfo = {
  at: number;
  status: number;
  retryAfter: string | null;
  message: string;
};

export type LlmMetrics = {
  requestsLastMinute: number;
  activeRequests: number;
  totalRequests: number;
  totalErrors: number;
  uptimeSeconds: number;
  lastRateLimit: LlmRateLimitInfo | null;
};

export type LlmUpstreamStatus = {
  checkedAt: number | null;
  ok: boolean | null;
  models: string[];
  currentModelMaxLen: number | null;
  error: string | null;
};

export type LlmMeta = {
  model: string;
  baseUrl: string;
  configured: boolean;
  limits: LlmLimits;
  metrics: LlmMetrics;
  upstream: LlmUpstreamStatus;
};

export type LlmConversationMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type StreamChatParams = {
  messages: LlmConversationMessage[];
  thinkingMode: ThinkingMode;
  temperature: number;
  topP: number;
  topK: number;
  presencePenalty: number;
  maxTokens: number;
  signal?: AbortSignal;
  onDelta: (delta: { content?: string; reasoning?: string }) => void;
};

export type StreamChatResult = {
  content: string;
  reasoning: string;
  usage: ChatUsage | null;
  finishReason: string | null;
  elapsedMs: number;
  firstTokenMs: number | null;
  model: string | null;
};

type UpstreamChunk = {
  error?: { message?: string };
  model?: string;
  usage?: ChatUsage;
  choices?: Array<{
    delta?: { content?: string | null; reasoning?: string | null };
    finish_reason?: string | null;
  }>;
};

export async function fetchLlmMeta(refresh = false): Promise<LlmMeta> {
  const response = await fetch(`/api/llm/meta${refresh ? "?refresh=1" : ""}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `HTTP ${response.status}`);
  }
  return (await response.json()) as LlmMeta;
}

export type HistoryMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning: string | null;
  usage: ChatUsage | null;
  model: string | null;
  thinkingMode: ThinkingMode | null;
  elapsedMs: number | null;
  firstTokenMs: number | null;
  stopped: boolean;
  finishReason: string | null;
  createdAt: number;
};

export type HistoryConversation = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: HistoryMessage[];
};

export type HistoryConversationSummary = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
};

export type HistorySaveMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  usage?: ChatUsage | null;
  model?: string | null;
  thinkingMode?: ThinkingMode | null;
  elapsedMs?: number;
  firstTokenMs?: number | null;
  stopped?: boolean;
  finishReason?: string | null;
};

export type HistorySaveResult = {
  conversationId: string;
  title: string;
  updatedAt: number;
  messageCount: number;
};

export async function fetchLatestConversation(): Promise<HistoryConversation | null> {
  const response = await fetch("/api/llm/history/latest", { cache: "no-store" });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(parseErrorBody(text, response.status));
  }
  const body = (await response.json()) as { conversation: HistoryConversation | null };
  return body.conversation;
}

export async function fetchConversationList(): Promise<HistoryConversationSummary[]> {
  const response = await fetch("/api/llm/history", { cache: "no-store" });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(parseErrorBody(text, response.status));
  }
  const body = (await response.json()) as {
    conversations: HistoryConversationSummary[];
  };
  return body.conversations;
}

export async function fetchConversation(id: string): Promise<HistoryConversation> {
  const response = await fetch(`/api/llm/history/${encodeURIComponent(id)}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(parseErrorBody(text, response.status));
  }
  const body = (await response.json()) as { conversation: HistoryConversation };
  return body.conversation;
}

export async function saveConversationHistory(
  conversationId: string | null,
  messages: HistorySaveMessage[],
  thinkingMode: ThinkingMode,
): Promise<HistorySaveResult> {
  const response = await fetch("/api/llm/history", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId,
      thinkingMode,
      messages: messages.map((message) => ({
        ...message,
        thinkingMode: message.thinkingMode ?? thinkingMode,
      })),
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(parseErrorBody(text, response.status));
  }
  return (await response.json()) as HistorySaveResult;
}

export async function deleteConversationHistory(conversationId: string): Promise<void> {
  const response = await fetch(`/api/llm/history/${encodeURIComponent(conversationId)}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(parseErrorBody(text, response.status));
  }
}

function parseErrorBody(text: string, status: number): string {
  let message = `HTTP ${status}`;
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } };
    if (parsed.error?.message) message = parsed.error.message;
  } catch {
    if (text.trim()) message = text.trim().slice(0, 300);
  }
  return message;
}

export async function streamChat(params: StreamChatParams): Promise<StreamChatResult> {
  const startedAt = performance.now();
  const response = await fetch("/api/llm/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: params.messages,
      thinkingMode: params.thinkingMode,
      temperature: params.temperature,
      topP: params.topP,
      topK: params.topK,
      presencePenalty: params.presencePenalty,
      maxTokens: params.maxTokens,
      stream: true,
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    const text = await response.text();
    const retryAfter = response.headers.get("Retry-After");
    let message = parseErrorBody(text, response.status);
    if (retryAfter) message += ` (Retry-After: ${retryAfter}s)`;
    const error = new Error(message) as Error & {
      status?: number;
      retryAfter?: string | null;
    };
    error.status = response.status;
    error.retryAfter = retryAfter;
    throw error;
  }

  if (!response.body) {
    throw new Error("Server tidak mengirim stream respons.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let reasoning = "";
  let usage: ChatUsage | null = null;
  let finishReason: string | null = null;
  let model: string | null = null;
  let firstTokenMs: number | null = null;

  function processLine(rawLine: string): boolean {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) return false;

    const payload = line.slice(5).trim();
    if (!payload) return false;
    if (payload === "[DONE]") return true;

    let parsed: UpstreamChunk;
    try {
      parsed = JSON.parse(payload) as UpstreamChunk;
    } catch {
      return false;
    }

    if (parsed.error?.message) {
      throw new Error(parsed.error.message);
    }
    if (parsed.model) model = parsed.model;
    if (parsed.usage) usage = parsed.usage;

    const choice = parsed.choices?.[0];
    if (!choice) return false;

    const delta = choice.delta ?? {};
    const contentDelta =
      typeof delta.content === "string" && delta.content.length > 0 ? delta.content : undefined;
    const reasoningDelta =
      typeof delta.reasoning === "string" && delta.reasoning.length > 0
        ? delta.reasoning
        : undefined;

    if ((contentDelta || reasoningDelta) && firstTokenMs === null) {
      firstTokenMs = performance.now() - startedAt;
    }
    if (contentDelta) content += contentDelta;
    if (reasoningDelta) reasoning += reasoningDelta;
    if (contentDelta || reasoningDelta) {
      params.onDelta({ content: contentDelta, reasoning: reasoningDelta });
    }
    if (choice.finish_reason) finishReason = choice.finish_reason;
    return false;
  }

  let done = false;
  while (!done) {
    const result = await reader.read();
    if (result.done) break;
    buffer += decoder.decode(result.value, { stream: true });

    let newlineIndex = buffer.indexOf("\n");
    while (newlineIndex >= 0) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      if (processLine(line)) {
        done = true;
        break;
      }
      newlineIndex = buffer.indexOf("\n");
    }
  }

  if (!done && buffer.trim()) {
    processLine(buffer);
  }

  return {
    content,
    reasoning,
    usage,
    finishReason,
    elapsedMs: performance.now() - startedAt,
    firstTokenMs,
    model,
  };
}
