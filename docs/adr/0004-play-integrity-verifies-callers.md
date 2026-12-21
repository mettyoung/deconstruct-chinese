# ADR-0004: Play Integrity decides who may call the Worker

| Status | Date | Related |
|---|---|---|
| Accepted | 2026-12-21 | [ADR-0003](0003-worker-proxy-holds-the-key.md), [fr4-openrouter-provider.md](../specs/fr4-openrouter-provider.md) |

## Context

[ADR-0003](0003-worker-proxy-holds-the-key.md) keeps the provider key safe, but the Worker's address can be read from the app. Without a check on the caller, anyone can use it for free translations and spend the day's credit, which stops translation for real users. The app is public on Google Play and has no accounts.

## Decision

- **Every translation needs a Play Integrity token,** checked by the Worker before anything is spent. It must come from our app, as published, installed from Play, on a genuine device.
- **Each token fits one request.** It carries a hash of the request body, and Google clears the verdict of a token that is decoded repeatedly.
- **A daily character quota per IP address** limits what one real installation, or someone misusing one, can use.
- **It fails closed.** If the token can't be checked or the quota can't be counted, nothing is translated.
- **Android only for now.** iOS needs App Attest before it ships; desktop and web have no equivalent.
- **Our own debug builds** can use a developer token, a Worker secret that is unset by default. It never goes into a release build.

## Consequences

- Scripts, modified apps, emulators and replayed requests are refused, and cost nothing at the provider.
- **People who sideloaded the app, or have no Google Play, can't translate.**
- Not absolute: someone automating the real app on a real phone still gets through, up to the quota.
- Translation now also depends on Google, and each call waits for one more request.
- The Worker holds a second secret, a Google service account key. It should be able to do nothing except check tokens.
- Google allows 10,000 checks a day by default, two per translation. That is more than the daily credit pays for, but someone sending junk tokens from many addresses could use it up. More can be requested.

## Alternatives considered

- **Firebase App Check.** Covers Android and iOS with less Worker code, but adds a Firebase project and SDK, and its tokens are normally reusable until they expire. Look at it again when iOS ships.
- **A secret or signature in the app.** Can be extracted, like the provider key.
- **Sign-in.** Works everywhere and allows exact quotas per person, but asks learners to sign in before translating, and fake accounts are still possible.
- **Only a quota per address and the spending cap.** Someone with many addresses could still use up every day's credit.
