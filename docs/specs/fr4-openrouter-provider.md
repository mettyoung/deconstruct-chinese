# FR4 — OpenRouter through a Worker proxy

| Release | Status | Date | Branch |
|---|---|---|---|
| FR4 | Implemented | 2026-12-21 | `fr4-openrouter-provider` |

## 1. Scope

Translation works again through a prepaid provider, with no provider key in the app, and failures show a readable message.

```
App (no key) ──▶ Cloudflare Worker (key, model, prompts, limits) ──▶ OpenRouter (qwen/qwen-plus)
                        │
                        └──▶ Google Play Integrity (is this our app?)
```

| # | Item | Detail |
|---|---|---|
| 1 | **Worker** that translates and nothing else | §3 |
| 2 | **Only our app may call it,** and only so much: Play Integrity, daily quota, credit cap | §3, §4 |
| 3 | **The app calls the Worker,** in the main app and the Android popup | §5 |
| 4 | **No key in any build;** keys stored by old versions are deleted | §6 |
| 5 | **Readable errors** instead of the provider's raw JSON | §7 |

**Out:**
- **Translation on iOS, desktop and web.** They have no Play Integrity, so the Worker refuses them. iOS needs App Attest before it ships.
- Accounts, caching translations.
- Prompt changes, or merging the two calls into one.

Decisions: [ADR-0002](../adr/0002-openrouter-as-provider.md) (provider and model), [ADR-0003](../adr/0003-worker-proxy-holds-the-key.md) (Worker holds the key), [ADR-0004](../adr/0004-play-integrity-verifies-callers.md) (who may call).

## 2. Current behaviour being changed

- `TranslatorRoute` and `TranslatePopupActivity` each construct `QwenService(AppSettings.apiKey)`, which calls DashScope directly.
- The key is compiled in: `BuildConfig.QWEN_API_KEY` on Android, generated `SecretsGenerated.kt` on iOS and desktop.
- `AppSettings.apiKey` prefers a **stored** key, which builds before June 2026 could save.
- Both ViewModels find the error type by searching the exception message for "401", "429" or "connect", and otherwise show the raw message.
- `logCurl` printed the `Authorization` header in every build. Already removed on this branch.

## 3. Worker (`worker/`)

TypeScript, no framework, deployed with Wrangler.

**`POST /v1/translate`**

```json
{ "mode": "stream", "text": "你好", "toEnglish": true, "useSimplified": false, "includeGrammarNote": true }
```

Header `X-Integrity-Token`: a standard Play Integrity token whose `requestHash` is the lowercase hex SHA-256 of the exact body bytes.

| `mode` | Upstream call | Reply |
|---|---|---|
| `stream` | Stage 1 prompt, `stream: true` | OpenRouter's SSE, passed through as it arrives |
| `full` | Stage 2 prompt, JSON mode | `{ "choices": [{ "message": { "role", "content" } }] }`, with everything else dropped |

- **Order of checks:** rate limit, request format, caller, quota, then the provider. Each refusal stops there.
- **Caller:** the Worker has Google decode the token and requires our package name, the matching hash, an age under 5 minutes, `PLAY_RECOGNIZED`, `MEETS_DEVICE_INTEGRITY` and `LICENSED`. Anything missing is a refusal.
- **Debug builds** send `X-Dev-Token` instead. It only works while the `DEV_TOKEN` secret is set, and the quota still applies.
- The prompts move from `OpenAiCompatibleTranslator` to the Worker word for word. The `translation|||pinyin` and breakdown JSON formats don't change.
- `model`, `temperature: 0` and `max_tokens` are set by the Worker. Unknown request fields are rejected.
- `max_tokens` grows with the text: `500 + 10 × length` for `stream`, `1,500 + 60 × length` up to 32,000 for `full`. OpenRouter refuses a call whose `max_tokens` could cost more than the credit left, so always asking for the maximum would waste the end of each day's credit.
- If the app disconnects, the upstream request is aborted, so cancelled typing doesn't keep costing (see §13 for `full`).
- A provider error event inside a stream is replaced with `{ "error": { "code": "upstream_error" } }`.
- **Logs** hold mode, text length, status and duration, or why a caller was refused. Never the text, a token or a key.

**Errors** are `{ "error": { "code": "…" } }`. The provider's own error body is never returned.

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_request` | Bad JSON, missing or unknown field, empty text |
| 403 | `not_verified` | No token, or it isn't from our app installed from Play on a genuine device |
| 413 | `text_too_long` | Over the limit in §4 |
| 429 | `rate_limited` | Limit per IP address, or upstream 429 |
| 429 | `quota_exceeded` | Daily quota per IP address used up |
| 503 | `unavailable` | Upstream 401, 402 or 403, or the caller or quota can't be checked: ours to fix |
| 502 | `upstream_error` | Any other upstream failure |

Other paths return 404, other methods 405.

**Compatibility:** installed apps depend on this. `/v1` only changes in ways old apps can ignore; anything else becomes `/v2`.

## 4. Limits

| Limit | Value | Where |
|---|---|---|
| Text length | 1,000 characters | Worker; the app checks too, to answer without a call |
| Requests | 30 a minute per IP address (15 translations) | Workers rate limiting binding |
| Text a day | **2,000 characters** per IP address, for each mode | Worker, one Durable Object per address; reset at midnight UTC |
| Spending | **$1 a day** | OpenRouter key limit, reset at midnight UTC |

- $1 covers about 2,000 short translations a day at about $0.0005 each, and is at most about $31 a month.
- The quota counts characters because cost follows length: 1,000 characters may cost around $0.035 (estimated). One address can use about $0.07 a day. It's about 150 short sentences, and every pause in typing that triggers a translation counts.
- The quota is exact. IPv6 addresses are grouped by /64. Only the count is stored, and it's deleted after the day ends.
- The rate limit is approximate: Cloudflare counts per location. People on one network share both the rate limit and the quota.
- These are first guesses. Look at them again after a few weeks of real use.

## 5. App (`network`)

```kotlin
class WorkerTranslationService(
    private val client: HttpClient = sharedClient,
    private val baseUrl: String = TRANSLATE_URL,         // https://translate.mettyoung.com/v1/translate
    private val proofFor: suspend (ByteArray) -> CallerProof? = ::callerProof
) : TranslationService
```

- **Integrity token:** Android asks for one right before each call, using `com.google.android.play:integrity` (standard API). It prepares the provider once when the app or popup opens, keeps it in memory, and prepares a new one once on `INTEGRITY_TOKEN_PROVIDER_INVALID`. The bytes it hashes must be the bytes it sends.
- Debug builds use the developer token from `local.properties` if there is one. A release build must not contain it.
- `TranslationService` doesn't change, so neither does the two-stage flow in the ViewModels.
- It keeps the SSE reading, `|||` splitting and JSON parsing from `OpenAiCompatibleTranslator`.
- `OpenAiCompatibleTranslator`, `QwenService`, `DoubaoService` and `OpenRouterService` are deleted; git keeps them.
- `TranslatorPopupViewModel` loses its `apiKey` parameter and the "Set your API key" message.

## 6. Removing the key

- **Gradle:** delete `qwenApiKey`, `generateIosSecrets`, `generateDesktopSecrets` and the `QWEN_API_KEY` `buildConfigField`.
- **Code:** delete the `Secrets` expect/actual files and `AppSettings.apiKey`.
- **Devices:** delete the stored `qwen_api_key` setting when `AppSettings` is first used, so both the app and the popup do it. Safe to repeat.
- **Worker:** the key is set with `wrangler secret put OPENROUTER_API_KEY`. For local runs it goes in `worker/.dev.vars`, added to `.gitignore` before the file exists.

## 7. Errors in the app

```kotlin
sealed interface TranslationFailure {
    data object TextTooLong : TranslationFailure     // 413
    data object NotVerified : TranslationFailure     // 403, or no token could be made
    data object RateLimited : TranslationFailure     // 429 rate_limited
    data object QuotaExceeded : TranslationFailure   // 429 quota_exceeded
    data object Unavailable : TranslationFailure     // 503
    data object Offline : TranslationFailure         // connection failure or timeout
    data object Unexpected : TranslationFailure      // any other status, empty or unparseable reply
}

class TranslationException(val failure: TranslationFailure) : Exception()

fun failureFor(status: Int, code: String?): TranslationFailure  // pure
fun messageFor(failure: TranslationFailure): String  // pure, shared by both ViewModels
```

| Failure | Message |
|---|---|
| `TextTooLong` | That's too long. Try up to 1,000 characters at a time. |
| `RateLimited` | Too many requests. Wait a moment and try again. |
| `NotVerified` | Couldn't verify this app. Install or update it from Google Play. |
| `QuotaExceeded` | You've reached today's translation limit. Please try again tomorrow. |
| `Unavailable` | Translation is unavailable right now. Please try again later. |
| `Offline` | Can't connect. Check your internet and try again. |
| `Unexpected` | Something went wrong. Please try again. |

- **Errors inside a stream:** OpenRouter can fail after the response has started, sending an SSE event with an `error` object under HTTP 200. The app treats it as `Unexpected`; today such an event is skipped silently.
- **Cancellation:** both ViewModels catch `Exception`, which includes `CancellationException`, so a request cancelled by typing can be shown as an error. Rethrow it.
- **Tradeoff:** one typed exception rather than a result type. `translateStream` is a `Flow`, where failing by exception is normal. It stops at the ViewModels; the UI only sees `TranslationState.Error`.

## 8. Setup (project owner, once)

1. Revoke the old DashScope key. **Done.**
2. OpenRouter: auto top-up off, and a key used only by this Worker with a $1 daily limit. **Done.**
3. Cloudflare: deploy the Worker and set `OPENROUTER_API_KEY`. **Done.**
4. Google: choose or create a Cloud project, link it under Play Integrity API in Play Console, and note its project number for the app. **Done:** `deconstruct-chinese`.
5. Google: a service account used only for this, stored as `GOOGLE_SERVICE_ACCOUNT`. **Done:** `play-integrity-checker`, with no roles. Its key pair was made locally and only the certificate uploaded; it expires in December 2036.
6. The Worker's final address. **Done:** `translate.mettyoung.com`; the `workers.dev` one is off.
7. Remove the old provider keys from `local.properties`. **Done.**

## 9. Acceptance criteria

- **AC1:** Main app and popup translate through the Worker: the translation streams first, then the breakdown.
- **AC2:** A release APK contains no provider key: no `sk-` key string and no `QWEN_API_KEY` or `OPENROUTER_API_KEY` in its unpacked files.
- **AC3:** Replacing the Worker's secret takes effect without an app release.
- **AC4:** The Worker refuses other models, prompts and fields, over-long text and too many requests, with the codes in §3.
- **AC11:** A call without a valid token for that exact body is refused before the provider is called. The Play-installed app works; a sideloaded copy shows the `NotVerified` message.
- **AC12:** A release APK contains no developer token.
- **AC5:** Neither a key, a token nor the user's text appears in app or Worker logs, or in an error reply.
- **AC6:** Every failure shows its message from §7; no raw JSON.
- **AC7:** An error event mid-stream becomes a failure. Text already streamed stays on screen.
- **AC8:** Typing during a request never shows an error for the cancelled one.
- **AC9:** A stored `qwen_api_key` is gone after the first start.
- **AC10:** Android, iOS, desktop and WASM compile; `desktopTest` and the Worker tests pass.

## 10. Testing

- **Worker** (Vitest, upstream faked): request validation, each error code, upstream body never leaked, model and prompts fixed, stream passed through, abort on disconnect, every reason to refuse a caller, Google failures, and the quota.
- **App** (`commonTest`):
  - `TranslationFailureTest`: status → failure → message.
  - `WorkerTranslationServiceTest` with Ktor `MockEngine`: request body, SSE success, SSE error event, error statuses. Needs `ktor-client-mock`.
  - Legacy key removal with in-memory settings. Needs `multiplatform-settings-test`.
  - ViewModel cancellation with a fake service. Needs `kotlinx-coroutines-test`.
- **Quality check, by hand:** about 10 usual sentences, both directions, Simplified and Traditional. Check the translation, tone marks, word splits and that the JSON parses.
- **Phone:** update through Play's internal track, since a sideloaded build can't pass the check; translate in the app and from the popup; time the first streamed text; inspect the APK for AC2.

## 11. Build order

1. Worker with tests, run locally against a fake provider. **Done.**
2. Deploy; check streaming, limits and a real translation with `curl`. **Done.**
3. Play Integrity and the daily quota in the Worker. **Done.**
4. `WorkerTranslationService`, integrity tokens, failures and cancellation, with tests. **Done.**
5. Switch both entry points; delete the adapters and all key plumbing. **Done.**
6. Quality check and APK inspection.
7. Bump `versionName` to 1.0.3, update CLAUDE.md, publish to the internal track, test on the phone, then release.

**Rollout:** installed versions call DashScope with the old key and are already failing, so revoking it first loses nothing. They start working again after updating.

**Rollback:** `npx wrangler rollback` for the Worker. The previous app version isn't a fallback, since its key is revoked.

## 12. Open questions

1. Do the Play privacy policy and data safety form need updating? Cloudflare and OpenRouter will both handle the text, and Google checks the device.
2. Do users in mainland China matter? `workers.dev` addresses may not be reachable there; a custom domain may help.

## 13. Implementation notes (as built)

- **Worker (step 1), 2026-12-21:** `worker/src/` has `index.ts` (routing, limits, upstream call), `request.ts` (validation) and `prompts.ts`. The prompts were copied from the Kotlin source by script and compared with it.
- **Checked in the local Workers runtime with a fake provider:** full and streamed replies, streaming piece by piece, error codes, the rate limit, and a deploy dry run.
- **Disconnects:** a dropped `stream` call aborts the upstream one. A dropped `full` call didn't in the local runtime on macOS, even with `enable_request_signal`, so it may run to the end and be paid for (about $0.0005 for a short sentence). On the deployed Worker it does seem to stop: a `full` call dropped after 1.6 s was billed $0.00013, against $0.00046 for a completed call on a text less than half as long.
- **Deployed (step 2), 2026-12-21:** real `stream` (both directions) and `full` translations work. First bytes took 1.2-1.8 s, and the full breakdown of a 13-character sentence 5.1 s. Such a sentence costs about $0.0005 in total.
- **Rate limit is approximate:** one connection was cut off after 29 requests, but 150 requests over parallel connections let 71 through, and a burst of 45 wasn't limited at all. The exact quota and the key's daily limit are what hold.
- **Caller check and quota (step 3), 2026-12-21:** in the local Workers runtime the quota let exactly 3 of 10 parallel 300-character requests into the 1,000 characters left. On the deployed Worker, 75 of 75 calls without a token were refused. During the first seconds of the rollout one call still reached the old version.
- **App (steps 4-5), 2026-12-21:** 29 desktop tests pass; Android, iOS, WASM and JS compile. The release APK contains no provider key, key name or developer token. 1.0.3 installed from Play's internal track translates on a phone, so a real integrity token is accepted.
- A changed input now resets the screen to idle. Before, the cancelled request's false error was what ended the spinner.
- For long, dense text the 32,000-token ceiling may cut the breakdown short. Check a 1,000-character text in the quality check.
