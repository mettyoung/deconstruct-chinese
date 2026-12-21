# ADR-0003: A Cloudflare Worker holds the provider key; the app ships none

| Status | Date | Related |
|---|---|---|
| Accepted | 2026-12-21 | [ADR-0002](0002-openrouter-as-provider.md), [fr4-openrouter-provider.md](../specs/fr4-openrouter-provider.md) |

## Context

The provider key was compiled into the Android, iOS and desktop apps. Reading it from `local.properties` or an environment variable keeps it out of git, but the build then writes its value into the app, where anyone with a build can read it. Usage that didn't come from this app appeared on that key.

A key in the app also can't be replaced without a release. The app has no backend or accounts.

## Decision

- **The key exists only as a Cloudflare Worker secret.** It's not in the app, the repo, or any build input.
- **The app calls the Worker, and the Worker calls OpenRouter.** The Worker lives in this repo, in `worker/`.
- **The Worker is a translation endpoint, not a general LLM proxy.** It owns the model, prompts and token limits; the app sends only the text and options.
- **Spending is limited:** a text length limit, a rate limit per IP address, and a **daily** credit limit on the OpenRouter key. Who may call at all is [ADR-0004](0004-play-integrity-verifies-callers.md).
- The Worker's address isn't a secret, and no "app token" pretends otherwise.

## Consequences

- Extracting the app gives an address, not a key. The key can be replaced in a minute without a release.
- Prompts and the model can change without a release. The reply format is now a contract with installed apps, so it can only change compatibly.
- If the day's credit is used up, translation stops until the reset. A daily limit keeps that to one day; a monthly one could mean weeks.
- One more thing to deploy, and one more hop. If the Worker is down, translation is down.
- The per-platform key plumbing in Gradle goes away.

## Alternatives considered

- **Bundled key with a spending cap** (the first draft of this ADR). No backend, but the key leaks by design, and replacing it needs a release.
- **Environment variable, obfuscation, R8 or encrypting the key in the app.** The app must hold the usable key to call the provider, so it can always be recovered.
- **A Worker that passes chat requests through unchanged.** Less to move, but anyone could use it as a free general LLM.
- **Users enter their own key.** Removed on purpose in June 2026: too much friction for learners.
- **Firebase Functions or a small server.** Does the same job with more setup; a server also has to be kept running.
