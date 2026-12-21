import { alert, type AlertKind, type Report } from "./alerts";
import { verifyCaller } from "./integrity";
import { messagesFor } from "./prompts";
import { addressGroup } from "./quota";
import { parseRequest, type TranslateRequest } from "./request";

export { AlertGate } from "./alerts";
export { DailyQuota } from "./quota";

export interface Env {
  OPENROUTER_API_KEY: string;
  RATE_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
  DAILY_QUOTA: {
    getByName(name: string): { charge(mode: TranslateRequest["mode"], characters: number): Promise<boolean> };
  };
  ALERT_GATE: { getByName(name: string): { shouldSend(kind: AlertKind): Promise<boolean> } };
  EMAIL: Pick<SendEmail, "send">;
  /** Where alerts go. A secret only because the repo is public. Unset means no emails. */
  ALERT_TO?: string;
  /** JSON key of the service account that may decode Play Integrity tokens. */
  GOOGLE_SERVICE_ACCOUNT?: string;
  /** Lets our own debug builds in, which Play can't vouch for. Unset means nobody. */
  DEV_TOKEN?: string;
  /** Only for local runs against a fake provider. */
  OPENROUTER_URL?: string;
}

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const MODEL = "qwen/qwen-plus";
const MAX_BODY_BYTES = 16_384;

const STATUS = {
  invalid_request: 400,
  not_verified: 403,
  not_found: 404,
  method_not_allowed: 405,
  text_too_long: 413,
  rate_limited: 429,
  quota_exceeded: 429,
  upstream_error: 502,
  unavailable: 503,
} as const;
type ErrorCode = keyof typeof STATUS;

export default {
  async fetch(request: Request, env: Env, ctx: Pick<ExecutionContext, "waitUntil">): Promise<Response> {
    const report: Report = (kind, detail) => ctx.waitUntil(alert(kind, detail, env));
    try {
      return await handle(request, env, report);
    } catch (error) {
      // The type only: a message could quote the request.
      report("crash", error instanceof Error ? error.name : "unknown");
      return failure("upstream_error");
    }
  },
};

async function handle(request: Request, env: Env, report: Report): Promise<Response> {
  if (new URL(request.url).pathname !== "/v1/translate") return failure("not_found");
  if (request.method !== "POST") return failure("method_not_allowed");

  const key = addressGroup(request.headers.get("CF-Connecting-IP") ?? "unknown");
  if (!(await env.RATE_LIMITER.limit({ key })).success) return failure("rate_limited");

  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY_BYTES) return failure("text_too_long");
  const body = await request.text();
  const parsed = parseRequest(body);
  if (!parsed.ok) return failure(parsed.code);
  if (!env.OPENROUTER_API_KEY) {
    report("budget", "the key is missing");
    return failure("unavailable");
  }

  const caller = await verifyCaller(request.headers, body, env);
  if (!caller.ok) {
    console.log(JSON.stringify({ refused: caller.code, reason: caller.reason }));
    if (caller.code === "unavailable") report("google", caller.reason);
    // Without a token it's a stranger, not our app; those are only logged.
    else if (caller.reason !== "no token") report("refused", caller.reason);
    return failure(caller.code);
  }
  try {
    const { mode, text } = parsed.value;
    if (!(await env.DAILY_QUOTA.getByName(key).charge(mode, text.length))) return failure("quota_exceeded");
  } catch {
    report("storage", "daily quota");
    return failure("unavailable"); // Can't count, so don't spend.
  }

  const startedAt = Date.now();
  const response = await translate(parsed.value, env, request.signal, report);
  // Never log the text or the key.
  console.log(
    JSON.stringify({
      mode: parsed.value.mode,
      chars: parsed.value.text.length,
      status: response.status,
      ms: Date.now() - startedAt,
    }),
  );
  return response;
}

async function translate(request: TranslateRequest, env: Env, signal: AbortSignal, report: Report): Promise<Response> {
  const streaming = request.mode === "stream";
  try {
    const upstream = await fetch(env.OPENROUTER_URL ?? OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        messages: messagesFor(request),
        temperature: 0,
        max_tokens: maxTokens(request),
        ...(streaming ? { stream: true } : { response_format: { type: "json_object" } }),
      }),
      signal,
    });

    if (!upstream.ok) {
      await upstream.body?.cancel();
      const code = codeFor(upstream.status);
      report(code === "unavailable" ? "budget" : "provider", `OpenRouter answered ${upstream.status}`);
      return failure(code);
    }
    if (!streaming) {
      const reply = await fullReply(upstream);
      if (!reply.ok) report("provider", "empty reply or an error under HTTP 200");
      return reply;
    }
    if (!upstream.body) return failure("upstream_error");
    return new Response(upstream.body.pipeThrough(hideStreamErrors(() => report("provider", "failed mid-stream"))), {
      headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch {
    // Network failure, unparseable reply, or the app hung up (nobody reads this then).
    if (!signal.aborted) report("provider", "no usable reply");
    return failure("upstream_error");
  }
}

/**
 * Scales with the text: the breakdown costs far more output than input. OpenRouter also
 * refuses a call when max_tokens could cost more than the credit left, so don't over-ask.
 */
export function maxTokens({ mode, text }: Pick<TranslateRequest, "mode" | "text">): number {
  return mode === "stream" ? 500 + 10 * text.length : Math.min(32_000, 1_500 + 60 * text.length);
}

function codeFor(status: number): ErrorCode {
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 402 || status === 403) return "unavailable";
  return "upstream_error";
}

/** Keeps only the content; OpenRouter can also report an error under HTTP 200. */
async function fullReply(upstream: Response): Promise<Response> {
  const body = (await upstream.json()) as { choices?: { message?: { content?: unknown } }[] };
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content === "") return failure("upstream_error");
  return Response.json({ choices: [{ message: { role: "assistant", content } }] }, { headers: noStore });
}

/** Passes SSE lines through, replacing a provider error event with our own. */
function hideStreamErrors(onError: () => void): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let rest = "";
  const clean = (line: string) => {
    if (!line.startsWith("data:") || !line.includes('"error"') || !isErrorEvent(line.slice(5))) return line;
    onError();
    return `data: ${JSON.stringify(errorBody("upstream_error"))}`;
  };
  return new TransformStream({
    transform(chunk, controller) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      if (lines.length > 0) controller.enqueue(encoder.encode(lines.map((line) => clean(line) + "\n").join("")));
    },
    flush(controller) {
      rest += decoder.decode();
      if (rest) controller.enqueue(encoder.encode(clean(rest)));
    },
  });
}

function isErrorEvent(payload: string): boolean {
  try {
    return Boolean((JSON.parse(payload) as { error?: unknown }).error);
  } catch {
    return true; // Mentions an error and can't be read: don't pass it on.
  }
}

const noStore = { "Cache-Control": "no-store" };
const errorBody = (code: ErrorCode) => ({ error: { code } });

function failure(code: ErrorCode): Response {
  return Response.json(errorBody(code), { status: STATUS[code], headers: noStore });
}
