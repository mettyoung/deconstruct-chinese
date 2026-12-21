import type { Env } from "./index";

export const PACKAGE_NAME = "com.mettyoung.deconstructchinese";
/** The app asks for a token right before each call, so an old one is a reused one. */
export const MAX_TOKEN_AGE_MS = 5 * 60_000;

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const DECODE_URL = `https://playintegrity.googleapis.com/v1/${PACKAGE_NAME}:decodeIntegrityToken`;
const SCOPE = "https://www.googleapis.com/auth/playintegrity";

/** `not_verified` is the caller's problem; `unavailable` is ours (setup, or Google is down). */
export type Verification = { ok: true } | { ok: false; code: "not_verified" | "unavailable"; reason: string };

interface Verdict {
  requestDetails?: { requestPackageName?: string; requestHash?: string; timestampMillis?: string | number };
  appIntegrity?: { appRecognitionVerdict?: string };
  deviceIntegrity?: { deviceRecognitionVerdict?: string[] };
  accountDetails?: { appLicensingVerdict?: string };
}

/** Is this exact body from our app, installed from Play, on a genuine device? Anything unclear is a no. */
export async function verifyCaller(headers: Headers, body: string, env: Env): Promise<Verification> {
  const devToken = headers.get("X-Dev-Token");
  if (devToken !== null) {
    // Hashing both sides keeps the comparison time independent of the secret.
    const matches = Boolean(env.DEV_TOKEN) && (await sha256Hex(devToken)) === (await sha256Hex(env.DEV_TOKEN!));
    return matches ? { ok: true } : refuse("dev token");
  }

  const token = headers.get("X-Integrity-Token");
  if (!token) return refuse("no token");
  try {
    const verdict = await decode(token, env);
    if (verdict === null) return refuse("unreadable token");
    const problem = problemWith(verdict, await sha256Hex(body), Date.now());
    return problem === null ? { ok: true } : refuse(problem);
  } catch (error) {
    return { ok: false, code: "unavailable", reason: error instanceof GoogleError ? error.message : "google call failed" };
  }
}

export function problemWith(verdict: Verdict, bodyHash: string, now: number): string | null {
  const { requestDetails: request, appIntegrity: app, deviceIntegrity: device, accountDetails: account } = verdict;
  if (request?.requestPackageName !== PACKAGE_NAME) return "package";
  if (request.requestHash !== bodyHash) return "request hash";
  const age = now - Number(request.timestampMillis);
  if (!(Math.abs(age) <= MAX_TOKEN_AGE_MS)) return "token age"; // Also refuses NaN.
  if (app?.appRecognitionVerdict !== "PLAY_RECOGNIZED") return "app";
  if (!device?.deviceRecognitionVerdict?.includes("MEETS_DEVICE_INTEGRITY")) return "device";
  if (account?.appLicensingVerdict !== "LICENSED") return "licence";
  return null;
}

const refuse = (reason: string): Verification => ({ ok: false, code: "not_verified", reason });

/** Its message is logged, so it never holds Google's reply. */
class GoogleError extends Error {}

/** Null when Google can't read the token. */
async function decode(token: string, env: Env): Promise<Verdict | null> {
  const response = await fetch(DECODE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken(env)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ integrity_token: token }),
  });
  if (response.status === 400) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401) cached = null;
    throw new GoogleError(`decode ${response.status}`);
  }
  return ((await response.json()) as { tokenPayloadExternal?: Verdict }).tokenPayloadExternal ?? null;
}

let cached: { token: string; account: string; expiresAt: number } | null = null;

/** Service account → signed JWT → access token, kept until shortly before it expires. */
async function accessToken(env: Env): Promise<string> {
  const secret = env.GOOGLE_SERVICE_ACCOUNT;
  if (!secret) throw new GoogleError("no service account");
  if (cached && cached.account === secret && cached.expiresAt > Date.now()) return cached.token;

  const account = JSON.parse(secret) as { client_email: string; private_key: string };
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: account.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 };
  const unsigned = `${base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64Url(JSON.stringify(claims))}`;
  const der = atob(account.private_key.replace(/-----[^-]+-----|\s/g, ""));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(der, (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = `${unsigned}.${base64Url(String.fromCharCode(...new Uint8Array(signature)))}`;

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new GoogleError(`sign-in ${response.status}`);
  }
  const reply = (await response.json()) as { access_token: string; expires_in: number };
  cached = { token: reply.access_token, account: secret, expiresAt: Date.now() + (reply.expires_in - 300) * 1000 };
  return cached.token;
}

const base64Url = (binary: string) => btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
