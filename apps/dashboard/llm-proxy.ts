import { mkdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Plugin } from "vite";

export type LlmProxyOptions = {
  baseUrl: string;
  model: string;
  apiKey: string;
  dbPath: string;
};

export const LLM_LIMITS = {
  contextWindow: 1_048_576,
  requestsPerMinute: 60,
  parallelRequests: 8,
  monthlyTokens: null,
} as const;

type UpstreamStatus = {
  checkedAt: number | null;
  ok: boolean | null;
  models: string[];
  currentModelMaxLen: number | null;
  error: string | null;
};

type RateLimitInfo = {
  at: number;
  status: number;
  retryAfter: string | null;
  message: string;
};

type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type HistoryUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number | null } | null;
};

type HistoryMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning: string | null;
  usage: HistoryUsage | null;
  model: string | null;
  thinkingMode: string | null;
  elapsedMs: number | null;
  firstTokenMs: number | null;
  stopped: boolean;
  finishReason: string | null;
};

type HistoryConversationRow = {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
};

type HistoryMessageRow = {
  id: string;
  role: string;
  content: string;
  reasoning: string | null;
  usage_json: string | null;
  model: string | null;
  thinking_mode: string | null;
  elapsed_ms: number | null;
  first_token_ms: number | null;
  stopped: number;
  finish_reason: string | null;
  created_at: number;
};

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const WINDOW_MS = 60_000;
const ROLES = new Set(["system", "user", "assistant"]);
const THINKING_MODES = new Set(["off", "low", "high", "xhigh"]);

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [key, value] of Object.entries(headers)) {
    res.setHeader(key, value);
  }
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;

    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Body request terlalu besar."));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, number));
}

function sanitizeMessages(raw: unknown): ChatMessage[] | null {
  if (!Array.isArray(raw)) return null;

  const messages: ChatMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const role = entry.role;
    const content = entry.content;
    if (typeof role !== "string" || !ROLES.has(role) || typeof content !== "string") continue;
    if (!content.trim()) continue;
    messages.push({ role: role as ChatMessage["role"], content });
  }
  return messages;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sanitizeUsage(raw: unknown): HistoryUsage | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entry = raw as Record<string, unknown>;
  const usage: HistoryUsage = {};
  const prompt = finiteNumber(entry.prompt_tokens);
  const completion = finiteNumber(entry.completion_tokens);
  const total = finiteNumber(entry.total_tokens);
  if (prompt !== null) usage.prompt_tokens = prompt;
  if (completion !== null) usage.completion_tokens = completion;
  if (total !== null) usage.total_tokens = total;

  const details = entry.completion_tokens_details;
  if (details && typeof details === "object" && !Array.isArray(details)) {
    const reasoning = finiteNumber((details as Record<string, unknown>).reasoning_tokens);
    if (reasoning !== null) {
      usage.completion_tokens_details = { reasoning_tokens: reasoning };
    }
  }

  return Object.keys(usage).length > 0 ? usage : null;
}

function sanitizeHistoryMessages(raw: unknown): HistoryMessage[] | null {
  if (!Array.isArray(raw)) return null;

  const messages: HistoryMessage[] = [];
  const usedIds = new Set<string>();
  for (const [index, item] of raw.entries()) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const role = entry.role;
    const content = entry.content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") continue;

    let id =
      typeof entry.id === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(entry.id)
        ? entry.id
        : `msg-${Date.now().toString(36)}-${index}`;
    while (usedIds.has(id)) id = `${id}-${index}`;
    usedIds.add(id);

    messages.push({
      id,
      role,
      content,
      reasoning: typeof entry.reasoning === "string" ? entry.reasoning : null,
      usage: sanitizeUsage(entry.usage),
      model: typeof entry.model === "string" ? entry.model.slice(0, 120) : null,
      thinkingMode:
        typeof entry.thinkingMode === "string" && THINKING_MODES.has(entry.thinkingMode)
          ? entry.thinkingMode
          : null,
      elapsedMs: finiteNumber(entry.elapsedMs),
      firstTokenMs: finiteNumber(entry.firstTokenMs),
      stopped: entry.stopped === true,
      finishReason: typeof entry.finishReason === "string" ? entry.finishReason.slice(0, 32) : null,
    });
  }

  return messages;
}

function deriveConversationTitle(messages: HistoryMessage[]): string {
  const firstUserMessage = messages.find((message) => message.role === "user");
  const title = (firstUserMessage?.content ?? "Percakapan tanpa judul")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return title || "Percakapan tanpa judul";
}

function mapHistoryMessageRow(row: HistoryMessageRow) {
  let usage: HistoryUsage | null = null;
  if (row.usage_json) {
    try {
      usage = sanitizeUsage(JSON.parse(row.usage_json));
    } catch {
      usage = null;
    }
  }
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    reasoning: row.reasoning,
    usage,
    model: row.model,
    thinkingMode: row.thinking_mode,
    elapsedMs: row.elapsed_ms,
    firstTokenMs: row.first_token_ms,
    stopped: Boolean(row.stopped),
    finishReason: row.finish_reason,
    createdAt: row.created_at,
  };
}

export function createLlmProxyPlugin(options: LlmProxyOptions): Plugin {
  const requestTimes: number[] = [];
  let activeRequests = 0;
  let totalRequests = 0;
  let totalErrors = 0;
  let lastRateLimit: RateLimitInfo | null = null;
  const startedAt = Date.now();

  let upstreamStatus: UpstreamStatus = {
    checkedAt: null,
    ok: null,
    models: [],
    currentModelMaxLen: null,
    error: null,
  };

  let database: DatabaseSync | null = null;

  function getDb(): DatabaseSync {
    if (database) return database;
    mkdirSync(path.dirname(options.dbPath), { recursive: true });
    const db = new DatabaseSync(options.dbPath);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        reasoning TEXT,
        usage_json TEXT,
        model TEXT,
        thinking_mode TEXT,
        elapsed_ms REAL,
        first_token_ms REAL,
        stopped INTEGER NOT NULL DEFAULT 0,
        finish_reason TEXT,
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conversation
        ON messages(conversation_id, position);
    `);
    const columns = db.prepare("PRAGMA table_info(messages)").all() as Array<{
      name: string;
    }>;
    if (!columns.some((column) => column.name === "finish_reason")) {
      db.exec("ALTER TABLE messages ADD COLUMN finish_reason TEXT");
    }
    database = db;
    return db;
  }

  function closeDb() {
    if (database) {
      database.close();
      database = null;
    }
  }

  function listConversations(limit = 50) {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT c.id, c.title, c.created_at, c.updated_at, COUNT(m.id) AS message_count
         FROM conversations c
         LEFT JOIN messages m ON m.conversation_id = c.id
         GROUP BY c.id
         ORDER BY c.updated_at DESC
         LIMIT ?`,
      )
      .all(limit) as Array<HistoryConversationRow & { message_count: number }>;
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messageCount: Number(row.message_count),
    }));
  }

  function loadConversation(conversationId: string) {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT id, title, created_at, updated_at
         FROM conversations
         WHERE id = ?`,
      )
      .get(conversationId) as HistoryConversationRow | undefined;
    if (!row) return null;

    const messages = db
      .prepare(
        `SELECT id, role, content, reasoning, usage_json, model, thinking_mode,
                elapsed_ms, first_token_ms, stopped, finish_reason, created_at
         FROM messages
         WHERE conversation_id = ?
         ORDER BY position ASC`,
      )
      .all(row.id) as HistoryMessageRow[];
    return {
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messages: messages.map(mapHistoryMessageRow),
    };
  }

  function loadLatestConversation() {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT id
         FROM conversations
         ORDER BY updated_at DESC
         LIMIT 1`,
      )
      .get() as { id: string } | undefined;
    return row ? loadConversation(row.id) : null;
  }

  function saveConversationSnapshot(conversationIdRaw: string | null, messages: HistoryMessage[]) {
    const db = getDb();
    const now = Date.now();
    const conversationId =
      conversationIdRaw && /^[A-Za-z0-9_-]{1,100}$/.test(conversationIdRaw)
        ? conversationIdRaw
        : `conv-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const existing = db
      .prepare("SELECT id, title, created_at FROM conversations WHERE id = ?")
      .get(conversationId) as HistoryConversationRow | undefined;
    const title = deriveConversationTitle(messages);

    db.exec("BEGIN IMMEDIATE");
    try {
      if (existing) {
        db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(now, conversationId);
      } else {
        db.prepare(
          "INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
        ).run(conversationId, title, now, now);
      }

      db.prepare("DELETE FROM messages WHERE conversation_id = ?").run(conversationId);
      const insert = db.prepare(
        `INSERT INTO messages (
          id, conversation_id, role, content, reasoning, usage_json, model,
          thinking_mode, elapsed_ms, first_token_ms, stopped, finish_reason,
          position, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      messages.forEach((message, index) => {
        insert.run(
          `${conversationId}-${index}`,
          conversationId,
          message.role,
          message.content,
          message.reasoning,
          message.usage ? JSON.stringify(message.usage) : null,
          message.model,
          message.thinkingMode,
          message.elapsedMs,
          message.firstTokenMs,
          message.stopped ? 1 : 0,
          message.finishReason,
          index,
          now,
        );
      });
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    return {
      conversationId,
      title: existing?.title ?? title,
      updatedAt: now,
      messageCount: messages.length,
    };
  }

  function deleteConversation(conversationId?: string) {
    const db = getDb();
    if (conversationId) {
      db.prepare("DELETE FROM conversations WHERE id = ?").run(conversationId);
    } else {
      db.prepare("DELETE FROM conversations").run();
    }
  }

  function pruneRequestTimes(now = Date.now()) {
    while (requestTimes.length > 0 && now - requestTimes[0] >= WINDOW_MS) {
      requestTimes.shift();
    }
  }

  async function refreshUpstreamStatus(): Promise<UpstreamStatus> {
    if (!options.apiKey) {
      upstreamStatus = {
        checkedAt: Date.now(),
        ok: false,
        models: [],
        currentModelMaxLen: null,
        error: "LLM_API_KEY belum diset di server.",
      };
      return upstreamStatus;
    }

    try {
      const response = await fetch(`${options.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${options.apiKey}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        const text = (await response.text()).slice(0, 200);
        throw new Error(`HTTP ${response.status}${text ? `: ${text}` : ""}`);
      }
      const body = (await response.json()) as {
        data?: Array<{ id?: string; max_model_len?: number | null }>;
      };
      const data = body.data ?? [];
      const models = data
        .map((item) => item.id)
        .filter((id): id is string => typeof id === "string");
      const target = data.find((item) => item.id === options.model);
      const modelAvailable = models.includes(options.model);
      upstreamStatus = {
        checkedAt: Date.now(),
        ok: modelAvailable,
        models,
        currentModelMaxLen: target?.max_model_len ?? null,
        error: modelAvailable ? null : `Model ${options.model} tidak ada di daftar /models.`,
      };
    } catch (error) {
      upstreamStatus = {
        checkedAt: Date.now(),
        ok: false,
        models: [],
        currentModelMaxLen: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }

    return upstreamStatus;
  }

  async function handleMeta(url: URL, res: ServerResponse) {
    const refresh = url.searchParams.get("refresh") === "1";
    if (refresh || upstreamStatus.checkedAt === null) {
      await refreshUpstreamStatus();
    }

    const now = Date.now();
    pruneRequestTimes(now);
    sendJson(res, 200, {
      model: options.model,
      baseUrl: options.baseUrl,
      configured: Boolean(options.apiKey),
      limits: LLM_LIMITS,
      metrics: {
        requestsLastMinute: requestTimes.length,
        activeRequests,
        totalRequests,
        totalErrors,
        uptimeSeconds: Math.floor((now - startedAt) / 1000),
        lastRateLimit,
      },
      upstream: upstreamStatus,
    });
  }

  async function handleHistory(req: IncomingMessage, res: ServerResponse, url: URL) {
    try {
      if (url.pathname === "/api/llm/history/latest") {
        if (req.method !== "GET") {
          sendJson(res, 405, { error: { message: "Gunakan GET." } });
          return;
        }
        sendJson(res, 200, { conversation: loadLatestConversation() });
        return;
      }

      if (url.pathname === "/api/llm/history") {
        if (req.method === "GET") {
          sendJson(res, 200, { conversations: listConversations() });
          return;
        }
        if (req.method === "DELETE") {
          deleteConversation();
          sendJson(res, 200, { deleted: true });
          return;
        }
        if (req.method === "POST") {
          let body: Record<string, unknown>;
          try {
            const raw = await readBody(req);
            const parsed: unknown = JSON.parse(raw || "{}");
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
              throw new Error("Body harus berupa objek JSON.");
            }
            body = parsed as Record<string, unknown>;
          } catch (error) {
            sendJson(res, 400, {
              error: {
                message: error instanceof Error ? error.message : "Body JSON tidak valid.",
              },
            });
            return;
          }

          const messages = sanitizeHistoryMessages(body.messages);
          if (!messages || messages.length === 0) {
            sendJson(res, 400, {
              error: { message: "messages wajib berisi minimal satu pesan." },
            });
            return;
          }
          const conversationId =
            typeof body.conversationId === "string" ? body.conversationId : null;
          const saved = saveConversationSnapshot(conversationId, messages);
          sendJson(res, 200, saved);
          return;
        }
        sendJson(res, 405, { error: { message: "Method tidak didukung." } });
        return;
      }

      if (url.pathname.startsWith("/api/llm/history/")) {
        const conversationId = decodeURIComponent(url.pathname.slice("/api/llm/history/".length));
        if (req.method === "GET") {
          const conversation = loadConversation(conversationId);
          if (!conversation) {
            sendJson(res, 404, { error: { message: "Percakapan tidak ditemukan." } });
            return;
          }
          sendJson(res, 200, { conversation });
          return;
        }
        if (req.method === "DELETE") {
          deleteConversation(conversationId);
          sendJson(res, 200, { deleted: true });
          return;
        }
        sendJson(res, 405, { error: { message: "Gunakan GET atau DELETE." } });
        return;
      }

      sendJson(res, 404, { error: { message: "Endpoint history tidak ditemukan." } });
    } catch (error) {
      sendJson(res, 500, {
        error: {
          message: error instanceof Error ? error.message : "Gagal mengakses database lokal.",
        },
      });
    }
  }

  async function handleChat(req: IncomingMessage, res: ServerResponse) {
    if (!options.apiKey) {
      sendJson(res, 503, {
        error: {
          message:
            "LLM_API_KEY belum diset di server. Set environment variable atau isi di apps/dashboard/.env.local.",
        },
      });
      return;
    }

    let body: Record<string, unknown>;
    try {
      const raw = await readBody(req);
      const parsed: unknown = JSON.parse(raw || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Body harus berupa objek JSON.");
      }
      body = parsed as Record<string, unknown>;
    } catch (error) {
      sendJson(res, 400, {
        error: {
          message: error instanceof Error ? error.message : "Body JSON tidak valid.",
        },
      });
      return;
    }

    const messages = sanitizeMessages(body.messages);
    if (
      !messages ||
      messages.length === 0 ||
      !messages.some((message) => message.role === "user")
    ) {
      sendJson(res, 400, {
        error: { message: "messages wajib berisi minimal satu pesan user." },
      });
      return;
    }

    const thinkingMode =
      typeof body.thinkingMode === "string" && THINKING_MODES.has(body.thinkingMode)
        ? body.thinkingMode
        : "off";
    const defaults =
      thinkingMode === "off"
        ? { temperature: 0.7, topP: 0.8, presencePenalty: 1.5 }
        : { temperature: 1.0, topP: 0.95, presencePenalty: 0 };
    const stream = body.stream !== false;
    const upstreamPayload = {
      model: options.model,
      messages,
      max_tokens: Math.round(clampNumber(body.maxTokens, 1024, 1, 16_384)),
      temperature: clampNumber(body.temperature, defaults.temperature, 0, 2),
      top_p: clampNumber(body.topP, defaults.topP, 0, 1),
      top_k: Math.round(clampNumber(body.topK, 20, 0, 100)),
      presence_penalty: clampNumber(body.presencePenalty, defaults.presencePenalty, -2, 2),
      chat_template_kwargs:
        thinkingMode === "off" ? { enable_thinking: false } : { reasoning_effort: thinkingMode },
      stream,
      ...(stream ? { stream_options: { include_usage: true } } : {}),
    };

    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on("close", onClose);

    const now = Date.now();
    pruneRequestTimes(now);
    requestTimes.push(now);
    totalRequests += 1;
    activeRequests += 1;

    try {
      const upstreamResponse = await fetch(`${options.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(upstreamPayload),
        signal: controller.signal,
      });

      if (!upstreamResponse.ok) {
        const text = await upstreamResponse.text();
        totalErrors += 1;
        const retryAfter = upstreamResponse.headers.get("Retry-After");

        if (upstreamResponse.status === 429) {
          let message = text.slice(0, 500);
          try {
            const parsed = JSON.parse(text) as { error?: { message?: string } };
            message = parsed.error?.message ?? message;
          } catch {
            // body bukan JSON; pakai teks mentah
          }
          lastRateLimit = {
            at: Date.now(),
            status: 429,
            retryAfter,
            message,
          };
        }

        const contentType = upstreamResponse.headers.get("Content-Type");
        if (contentType) res.setHeader("Content-Type", contentType);
        if (retryAfter) res.setHeader("Retry-After", retryAfter);
        res.setHeader("Cache-Control", "no-store");
        res.statusCode = upstreamResponse.status;
        res.end(text);
        return;
      }

      if (!stream) {
        const text = await upstreamResponse.text();
        res.statusCode = 200;
        res.setHeader(
          "Content-Type",
          upstreamResponse.headers.get("Content-Type") ?? "application/json",
        );
        res.setHeader("Cache-Control", "no-store");
        res.end(text);
        return;
      }

      if (!upstreamResponse.body) {
        totalErrors += 1;
        sendJson(res, 502, { error: { message: "Upstream tidak mengirim stream." } });
        return;
      }

      res.statusCode = 200;
      res.setHeader(
        "Content-Type",
        upstreamResponse.headers.get("Content-Type") ?? "text/event-stream; charset=utf-8",
      );
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");

      const reader = upstreamResponse.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done || res.writableEnded) break;
          res.write(Buffer.from(value));
        }
        if (!res.writableEnded) res.end();
      } catch (streamError) {
        if (controller.signal.aborted || res.writableEnded) {
          if (!res.writableEnded) res.end();
          return;
        }
        totalErrors += 1;
        const message =
          streamError instanceof Error ? streamError.message : "Stream upstream terputus.";
        res.write(`data: ${JSON.stringify({ error: { message } })}\n\n`);
        if (!res.writableEnded) res.end();
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      totalErrors += 1;
      if (!res.headersSent) {
        sendJson(res, 502, {
          error: {
            message: error instanceof Error ? error.message : "Gagal menghubungi upstream LLM.",
          },
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      res.off("close", onClose);
      activeRequests = Math.max(0, activeRequests - 1);
    }
  }

  const middleware = (
    req: IncomingMessage,
    res: ServerResponse,
    next: (error?: unknown) => void,
  ) => {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (url.pathname === "/api/llm/meta") {
      if (req.method !== "GET") {
        sendJson(res, 405, { error: { message: "Gunakan GET." } });
        return;
      }
      void handleMeta(url, res);
      return;
    }

    if (url.pathname === "/api/llm/chat") {
      if (req.method !== "POST") {
        sendJson(res, 405, { error: { message: "Gunakan POST." } });
        return;
      }
      void handleChat(req, res);
      return;
    }

    if (
      url.pathname === "/api/llm/history" ||
      url.pathname === "/api/llm/history/latest" ||
      url.pathname.startsWith("/api/llm/history/")
    ) {
      void handleHistory(req, res, url);
      return;
    }

    next();
  };

  return {
    name: "poc-llm-proxy",
    configureServer(server) {
      server.middlewares.use(middleware);
      server.httpServer?.once("close", closeDb);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
      server.httpServer?.once("close", closeDb);
    },
  };
}
