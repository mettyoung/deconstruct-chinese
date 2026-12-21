import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { maxTokens, type Env } from "../src/index";
import { AlertGate, ALERTS } from "../src/alerts";
import { MAX_TOKEN_AGE_MS, PACKAGE_NAME, sha256Hex } from "../src/integrity";
import { messagesFor } from "../src/prompts";
import { addressGroup, DAILY_CHARACTERS, DailyQuota } from "../src/quota";
import { MAX_TEXT_LENGTH, type TranslateRequest } from "../src/request";

const KEY = "test-provider-key";
const SECRET_DETAIL = "provider internal detail";
const valid: TranslateRequest = {
  mode: "full",
  text: "你好",
  toEnglish: true,
  useSimplified: false,
  includeGrammarNote: true,
};

const upstream = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const limit = vi.fn(async (_: { key: string }) => ({ success: true }));
const charge = vi.fn(async (_mode: string, _characters: number) => true);
const getByName = vi.fn((_: string) => ({ charge }));
const keyPair = (await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;
const pkcs8 = new Uint8Array((await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)) as ArrayBuffer);
const privateKey = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...pkcs8))}\n-----END PRIVATE KEY-----\n`;
const shouldSend = vi.fn(async (_: string) => true);
const email = vi.fn(async (_: unknown) => ({ messageId: "1" }));
let background: Promise<unknown>[] = [];
const ctx = { waitUntil: (work: Promise<unknown>) => void background.push(work) };
const env: Env = {
  ALERT_GATE: { getByName: () => ({ shouldSend }) },
  EMAIL: { send: email },
  ALERT_TO: "owner@test",
  OPENROUTER_API_KEY: KEY,
  RATE_LIMITER: { limit },
  DAILY_QUOTA: { getByName },
  GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: "worker@test", private_key: privateKey }),
};

const signIn = vi.fn(async () => Response.json({ access_token: "google-access", expires_in: 3600 }));
const decode = vi.fn<(init: RequestInit) => Promise<Response>>();
const verdict = (requestHash: string) => ({
  requestDetails: { requestPackageName: PACKAGE_NAME, requestHash, timestampMillis: String(Date.now()) },
  appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED" },
  deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
  accountDetails: { appLicensingVerdict: "LICENSED" },
});
/** The fake token is the hash itself, so by default every token fits its own body. */
const genuine = async (init: RequestInit) =>
  Response.json({ tokenPayloadExternal: verdict(JSON.parse(init.body as string).integrity_token) });

beforeEach(() => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://oauth2.googleapis.com/")) return signIn();
    if (url.startsWith("https://playintegrity.googleapis.com/")) return decode(init);
    return upstream(url, init);
  });
  decode.mockImplementation(genuine);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  background = [];
  upstream.mockImplementation(async () => completion('{"ok":true}'));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  upstream.mockReset();
  decode.mockReset();
  charge.mockReset().mockResolvedValue(true);
  shouldSend.mockReset().mockResolvedValue(true);
  email.mockReset().mockResolvedValue({ messageId: "1" });
  getByName.mockReset().mockReturnValue({ charge });
  limit.mockReset().mockResolvedValue({ success: true });
});

const completion = (content: string) => Response.json({ id: "gen-1", choices: [{ message: { content } }] });

async function send(body: unknown, init: RequestInit = {}, path = "/v1/translate", environment = env) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const request = new Request(`https://worker.test${path}`, {
    method: "POST",
    headers: { "CF-Connecting-IP": "203.0.113.7", "X-Integrity-Token": await sha256Hex(text) },
    body: text,
    ...init,
  });
  return worker.fetch(request, environment, ctx);
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: { code } });
}

const sentBody = () => JSON.parse(upstream.mock.calls[0]![1].body as string);

describe("request checks", () => {
  it("refuses other paths and methods", async () => {
    await expectError(await send(valid, {}, "/v1/chat/completions"), 404, "not_found");
    await expectError(await send(valid, { method: "GET", body: undefined }), 405, "method_not_allowed");
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ["not JSON", "{"],
    ["an array", []],
    ["null", "null"],
    ["empty text", { ...valid, text: "  " }],
    ["an unknown mode", { ...valid, mode: "chat" }],
    ["a missing field", { ...valid, toEnglish: undefined }],
    ["a wrong type", { ...valid, useSimplified: "yes" }],
    ["its own model", { ...valid, model: "openai/gpt" }],
    ["its own messages", { ...valid, messages: [] }],
  ])("refuses %s", async (_, body) => {
    await expectError(await send(body), 400, "invalid_request");
    expect(upstream).not.toHaveBeenCalled();
  });

  it("limits the text length", async () => {
    expect((await send({ ...valid, text: "字".repeat(MAX_TEXT_LENGTH) })).status).toBe(200);
    await expectError(await send({ ...valid, text: "字".repeat(MAX_TEXT_LENGTH + 1) }), 413, "text_too_long");
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("limits requests per IP address", async () => {
    limit.mockResolvedValue({ success: false });
    await expectError(await send(valid), 429, "rate_limited");
    expect(limit).toHaveBeenCalledWith({ key: "203.0.113.7" });
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe("caller check", () => {
  const withHeaders = (headers: Record<string, string>, environment = env) =>
    send(valid, { headers }, undefined, environment);
  const decodesTo = (change: object) =>
    decode.mockImplementation(async (init) => {
      const original = verdict(JSON.parse(init.body as string).integrity_token);
      return Response.json({ tokenPayloadExternal: { ...original, ...change } });
    });
  afterEach(() => expect(charge.mock.calls.length).toBe(upstream.mock.calls.length));

  it("refuses a call without a token before asking Google", async () => {
    await expectError(await withHeaders({}), 403, "not_verified");
    expect(decode).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses a token made for another request", async () => {
    await expectError(await withHeaders({ "X-Integrity-Token": await sha256Hex("other") }), 403, "not_verified");
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ["another package", { requestDetails: { requestPackageName: "com.other" } }],
    ["a modified app", { appIntegrity: { appRecognitionVerdict: "UNRECOGNIZED_VERSION" } }],
    ["a reused token, whose verdicts Google clears", { deviceIntegrity: { deviceRecognitionVerdict: [] } }],
    ["an untrusted device", { deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_BASIC_INTEGRITY"] } }],
    ["a missing device verdict", { deviceIntegrity: {} }],
    ["a sideloaded app", { accountDetails: { appLicensingVerdict: "UNLICENSED" } }],
    ["an unevaluated licence", { accountDetails: { appLicensingVerdict: "UNEVALUATED" } }],
  ])("refuses %s", async (_, change) => {
    decodesTo(change);
    await expectError(await send(valid), 403, "not_verified");
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ["old", () => String(Date.now() - MAX_TOKEN_AGE_MS - 1_000)],
    ["undated", () => undefined],
  ])("refuses an %s token", async (_, timestampMillis) => {
    const requestDetails = { ...verdict(await sha256Hex(JSON.stringify(valid))).requestDetails };
    decodesTo({ requestDetails: { ...requestDetails, timestampMillis: timestampMillis() } });
    await expectError(await send(valid), 403, "not_verified");
  });

  it.each([
    [400, 403, "not_verified"],
    [401, 503, "unavailable"],
    [403, 503, "unavailable"],
    [429, 503, "unavailable"],
    [500, 503, "unavailable"],
  ])("stays closed when Google answers %i", async (from, to, code) => {
    decode.mockResolvedValue(new Response(SECRET_DETAIL, { status: from }));
    await expectError(await send(valid), to, code);
    expect(upstream).not.toHaveBeenCalled();
    expect(vi.mocked(console.log).mock.calls.flat().join()).not.toContain(SECRET_DETAIL);
  });

  it("stays closed without a service account, or with a broken one", async () => {
    for (const GOOGLE_SERVICE_ACCOUNT of [undefined, "{", "{}"]) {
      await expectError(await send(valid, {}, undefined, { ...env, GOOGLE_SERVICE_ACCOUNT }), 503, "unavailable");
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it("accepts the dev token only when one is set", async () => {
    const dev = { ...env, DEV_TOKEN: "dev-secret" };
    expect((await withHeaders({ "X-Dev-Token": "dev-secret" }, dev)).status).toBe(200);
    await expectError(await withHeaders({ "X-Dev-Token": "wrong" }, dev), 403, "not_verified");
    await expectError(await withHeaders({ "X-Dev-Token": "" }, { ...env, DEV_TOKEN: "" }), 403, "not_verified");
    await expectError(await withHeaders({ "X-Dev-Token": "undefined" }), 403, "not_verified");
    expect(decode).not.toHaveBeenCalled();
  });
});

describe("daily quota", () => {
  it("charges the text to the address before translating", async () => {
    await send(valid);
    expect(getByName).toHaveBeenCalledWith("203.0.113.7");
    expect(charge).toHaveBeenCalledWith("full", 2);
  });

  it("refuses when used up, or when it can't count", async () => {
    charge.mockResolvedValueOnce(false);
    await expectError(await send(valid), 429, "quota_exceeded");
    charge.mockRejectedValueOnce(new Error("storage"));
    await expectError(await send(valid), 503, "unavailable");
    expect(upstream).not.toHaveBeenCalled();
  });

  it("groups IPv6 addresses by /64", () => {
    expect(addressGroup("203.0.113.7")).toBe("203.0.113.7");
    expect(addressGroup("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(addressGroup("2001:db8:1:2::9")).toBe("2001:db8:1:2::/64");
    expect(addressGroup("2001:db8::9")).toBe("2001:db8:0:0::/64");
    expect(addressGroup("::1")).toBe("0:0:0:0::/64");
  });

  it("counts each mode up to the limit, resets at midnight UTC and cleans up", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-21T23:00:00Z") });
    try {
      const data = new Map<string, unknown>();
      const setAlarm = vi.fn();
      const storage = {
        get: async (key: string) => data.get(key),
        put: async (key: string, value: unknown) => void data.set(key, value),
        deleteAll: async () => data.clear(),
        setAlarm,
      };
      const quota = new DailyQuota({ storage } as unknown as DurableObjectState, {});
      expect(await quota.charge("full", DAILY_CHARACTERS - 1)).toBe(true);
      expect(setAlarm).toHaveBeenCalledWith(Date.parse("2026-12-22T00:00:00Z"));
      expect(await quota.charge("full", 2)).toBe(false);
      expect(await quota.charge("full", 1)).toBe(true);
      expect(await quota.charge("full", 1)).toBe(false);
      expect(await quota.charge("stream", DAILY_CHARACTERS)).toBe(true);

      vi.setSystemTime(new Date("2026-12-22T00:00:01Z"));
      expect(await quota.charge("full", DAILY_CHARACTERS)).toBe(true);
      await quota.alarm(); // Late: today's count must survive.
      expect(await quota.charge("full", 1)).toBe(false);
      vi.setSystemTime(new Date("2026-12-23T00:00:01Z"));
      await quota.alarm();
      expect(data.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("upstream call", () => {
  it("fixes the provider, model and JSON mode", async () => {
    await send(valid);
    const [url, init] = upstream.mock.calls[0]!;
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${KEY}`);
    expect(sentBody()).toMatchObject({
      model: "qwen/qwen-plus",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: messagesFor(valid),
    });
    expect(sentBody()).not.toHaveProperty("stream");
  });

  it("scales max_tokens with the text, up to the model's limit", () => {
    expect(maxTokens({ mode: "full", text: "你好" })).toBe(1_620);
    expect(maxTokens({ mode: "full", text: "字".repeat(1000) })).toBe(32_000);
    expect(maxTokens({ mode: "stream", text: "你好" })).toBe(520);
  });

  it("is aborted when the app disconnects", async () => {
    const app = new AbortController();
    upstream.mockImplementation(
      (_, init) =>
        new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))),
    );
    const pending = send(valid, { signal: app.signal });
    await vi.waitFor(() => expect(upstream).toHaveBeenCalled());
    app.abort();
    await pending;
    expect(upstream.mock.calls[0]![1].signal!.aborted).toBe(true);
  });
});

describe("prompts", () => {
  it("asks for the script and direction chosen", () => {
    const prompt = (change: Partial<TranslateRequest>) => messagesFor({ ...valid, ...change })[1]!.content;
    expect(prompt({})).toMatch(/^Translate the following Chinese text into English\.[^]*Input: "你好"/);
    expect(prompt({ toEnglish: false, useSimplified: true })).toMatch(/into Simplified Chinese \(简体中文\)/);
    expect(prompt({ toEnglish: false })).toMatch(/into Traditional Chinese \(繁體中文\)/);
    expect(prompt({ mode: "stream" })).toContain("<English translation>|||<pinyin");
    expect(prompt({ mode: "stream", toEnglish: false })).toContain("translation>|||<pinyin");
  });

  it("asks for a grammar note only when wanted", () => {
    for (const toEnglish of [true, false]) {
      const [on, off] = [true, false].map(
        (includeGrammarNote) => messagesFor({ ...valid, toEnglish, includeGrammarNote })[1]!.content,
      );
      expect(on).toContain("grammarNote");
      expect(off).not.toContain("grammarNote");
    }
  });
});

describe("full replies", () => {
  it("returns only the content", async () => {
    const response = await send(valid);
    expect(await response.json()).toEqual({ choices: [{ message: { role: "assistant", content: '{"ok":true}' } }] });
  });

  it.each([
    [401, 503, "unavailable"],
    [402, 503, "unavailable"],
    [403, 503, "unavailable"],
    [429, 429, "rate_limited"],
    [400, 502, "upstream_error"],
    [500, 502, "upstream_error"],
  ])("turns upstream %i into %i %s without its body", async (from, to, code) => {
    upstream.mockResolvedValue(new Response(SECRET_DETAIL, { status: from }));
    await expectError(await send(valid), to, code);
  });

  it.each([
    ["an error under HTTP 200", () => Response.json({ error: { message: SECRET_DETAIL } })],
    ["empty content", () => completion("")],
    ["a reply that isn't JSON", () => new Response("<html>")],
  ])("treats %s as an upstream error", async (_, reply) => {
    upstream.mockResolvedValue(reply());
    await expectError(await send(valid), 502, "upstream_error");
  });

  it("reports a network failure and a missing key", async () => {
    upstream.mockRejectedValue(new Error(SECRET_DETAIL));
    await expectError(await send(valid), 502, "upstream_error");
    await expectError(await send(valid, {}, undefined, { ...env, OPENROUTER_API_KEY: "" }), 503, "unavailable");
  });
});

describe("streamed replies", () => {
  const stream = { ...valid, mode: "stream" };
  const encoder = new TextEncoder();

  it("arrive piece by piece, before the provider has finished", async () => {
    let source!: ReadableStreamDefaultController<Uint8Array>;
    upstream.mockResolvedValue(new Response(new ReadableStream({ start: (c) => void (source = c) })));
    const response = await send(stream);
    expect(response.headers.get("Content-Type")).toContain("text/event-stream");
    expect(sentBody()).toMatchObject({ stream: true });
    expect(sentBody()).not.toHaveProperty("response_format");

    const reader = response.body!.getReader();
    source.enqueue(encoder.encode('data: {"n":1}\n\n'));
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: {"n":1}\n\n');
    source.enqueue(encoder.encode("data: [DONE]\n\n"));
    source.close();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: [DONE]\n\n");
  });

  it("are unchanged however the bytes are split, even inside a character", async () => {
    const text = 'data: {"choices":[{"delta":{"content":"你好 \\"error\\""}}]}\n\ndata: [DONE]';
    const bytes = encoder.encode(text);
    upstream.mockResolvedValue(
      new Response(
        new ReadableStream({
          start(c) {
            for (const byte of bytes) c.enqueue(new Uint8Array([byte]));
            c.close();
          },
        }),
      ),
    );
    expect(await (await send(stream)).text()).toBe(text);
  });

  it("hide the provider's error event", async () => {
    upstream.mockResolvedValue(
      new Response(`data: {"n":1}\n\ndata: {"error":{"message":"${SECRET_DETAIL}"},"choices":[]}\n\n`),
    );
    expect(await (await send(stream)).text()).toBe('data: {"n":1}\n\ndata: {"error":{"code":"upstream_error"}}\n\n');
  });

  it("use the same error codes before the stream starts", async () => {
    upstream.mockResolvedValue(new Response(SECRET_DETAIL, { status: 402 }));
    await expectError(await send(stream), 503, "unavailable");
  });
});

describe("alerts", () => {
  const alerted = async () => {
    await Promise.all(background);
    return shouldSend.mock.calls.map(([kind]) => kind);
  };

  it("emails the owner what failed, without user data or keys", async () => {
    upstream.mockResolvedValue(new Response(SECRET_DETAIL, { status: 402 }));
    await send({ ...valid, text: "秘密的话" });
    expect(await alerted()).toEqual(["budget"]);
    const message = email.mock.calls[0]![0] as { to: string; subject: string; text: string };
    expect(message.to).toBe("owner@test");
    expect(message.subject).toContain("Translation is down");
    expect(message.text).toContain("OpenRouter answered 402");
    for (const secret of ["秘密", KEY, SECRET_DETAIL, "203.0.113.7"]) expect(message.text).not.toContain(secret);
  });

  it.each([
    ["provider", () => void upstream.mockResolvedValue(new Response("", { status: 500 }))],
    ["provider", () => void upstream.mockRejectedValue(new Error("network"))],
    ["provider", () => void upstream.mockResolvedValue(completion(""))],
    ["google", () => void decode.mockResolvedValue(new Response("", { status: 500 }))],
    ["refused", () => void decode.mockResolvedValue(new Response("", { status: 400 }))],
    ["storage", () => void charge.mockRejectedValue(new Error("storage"))],
    ["crash", () => void limit.mockRejectedValue(new Error("bug"))],
  ])("reports %s problems", async (kind, breakIt) => {
    breakIt();
    expect((await send(valid)).ok).toBe(false);
    expect(await alerted()).toEqual([kind]);
  });

  it("reports a failure in the middle of a stream", async () => {
    upstream.mockResolvedValue(new Response('data: {"error":{"message":"x"}}\n\n'));
    await (await send({ ...valid, mode: "stream" })).text();
    expect(await alerted()).toEqual(["provider"]);
  });

  it("stays silent for normal use, users' limits, strangers and hang-ups", async () => {
    await send(valid);
    await send("{");
    await send(valid, { headers: {} });
    charge.mockResolvedValueOnce(false);
    await send(valid);
    const app = new AbortController();
    upstream.mockImplementation(async () => {
      app.abort();
      throw new Error("aborted");
    });
    await send(valid, { signal: app.signal });
    expect(await alerted()).toEqual([]);
  });

  it("doesn't email while quiet, or without an address, and survives a failed email", async () => {
    upstream.mockImplementation(async () => new Response("", { status: 402 }));
    shouldSend.mockResolvedValueOnce(false);
    await send(valid);
    await send(valid, {}, undefined, { ...env, ALERT_TO: undefined });
    await alerted();
    expect(email).not.toHaveBeenCalled();
    email.mockRejectedValue(new Error("mail"));
    await expectError(await send(valid), 503, "unavailable");
    await alerted();
    expect(email).toHaveBeenCalledTimes(1);
  });

  it("waits for repeats, then stays quiet", async () => {
    vi.useFakeTimers({ now: 1_000_000_000 });
    try {
      const data = new Map<string, unknown>();
      const put = vi.fn(async (key: string, value: unknown) => void data.set(key, value));
      const storage = { get: async (key: string) => data.get(key), put };
      const gate = new AlertGate({ storage } as unknown as DurableObjectState, {} as Env);
      const { within, quiet } = ALERTS.provider;
      expect(await gate.shouldSend("budget")).toBe(true);
      expect(await gate.shouldSend("provider")).toBe(false);
      expect(await gate.shouldSend("provider")).toBe(false);
      vi.advanceTimersByTime(within + 1); // Too old to count.
      expect(await gate.shouldSend("provider")).toBe(false);
      expect(await gate.shouldSend("provider")).toBe(false);
      expect(await gate.shouldSend("provider")).toBe(true);
      put.mockClear();
      expect(await gate.shouldSend("provider")).toBe(false);
      expect(put).not.toHaveBeenCalled();
      vi.advanceTimersByTime(quiet);
      for (const send of [false, false, true]) expect(await gate.shouldSend("provider")).toBe(send);
    } finally {
      vi.useRealTimers();
    }
  });
});

it("logs neither the text nor the key", async () => {
  await send({ ...valid, text: "秘密的话" });
  const logged = vi.mocked(console.log).mock.calls.flat().join("\n");
  expect(JSON.parse(logged)).toMatchObject({ mode: "full", chars: 4, status: 200 });
  expect(logged).not.toContain("秘密");
  expect(logged).not.toContain(KEY);
});
