# ADR-0002: OpenRouter as the translation provider, still on `qwen-plus`

| Status | Date | Related |
|---|---|---|
| Accepted | 2026-12-21 | [ADR-0003](0003-worker-proxy-holds-the-key.md), [fr4-openrouter-provider.md](../specs/fr4-openrouter-provider.md) |

## Context

The app calls Alibaba DashScope directly. That account is postpaid: once the new-user quota ends, usage is billed with no hard stop, and an overdue balance blocks every call. The app was down for that reason in December 2026.

OpenRouter's API is OpenAI-compatible, the format the app's prompts and parsing already use.

## Decision

- Use **OpenRouter** (`https://openrouter.ai/api/v1/chat/completions`), called by the Worker (ADR-0003), never by the app.
- Keep the model: **`qwen/qwen-plus`**, not `qwen/qwen3-14b`, the default in the app's unused adapter. Changing provider and model together would make a quality change hard to trace.
- No provider switch in Settings and no automatic fallback.

## Consequences

- Credit is prepaid, so spending stops at the balance as long as auto top-up is off.
- List price on 2026-12-21 is $0.26 / $0.78 per 1M input / output tokens, against $0.40 / $1.20 direct. A 5.5% fee ($0.80 minimum) applies when buying credit.
- Trying another model is a one-line change in the Worker, with no app release.
- **The model may be older.** OpenRouter labels the endpoint `qwen-plus-2025-01-25`; Alibaba says its own alias matches `qwen-plus-2025-12-01`. FR4 compares outputs before release.
- One more company sees the text being translated, and one more service can be down. Alibaba is the only host of `qwen-plus` there, so OpenRouter adds no redundancy for this model.

## Alternatives considered

- **Stay on DashScope with a new key.** Least change, but still postpaid, so a leaked key can run up a bill again.
- **`qwen/qwen3-14b`.** About a third of the price, but it's a small hybrid reasoning model and its breakdown quality is untested. At personal usage the saving is cents a month.
- **`qwen/qwen3.7-flash`.** Cheapest, also untested. Worth trying later.
- **Doubao.** Needs its own account and has no advantage here.
