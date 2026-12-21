# Translation Worker

Live at `https://translate.mettyoung.com`. Holds the provider key and turns the app's requests into OpenRouter calls. Contract, limits and reasons: [FR4 spec](../docs/specs/fr4-openrouter-provider.md), [ADR-0003](../docs/adr/0003-worker-proxy-holds-the-key.md), [ADR-0004](../docs/adr/0004-play-integrity-verifies-callers.md).

```bash
npm install
npm test && npm run typecheck

# Run locally against OpenRouter: put OPENROUTER_API_KEY=… and DEV_TOKEN=… in
# .dev.vars (gitignored), and send the same value in an X-Dev-Token header
npm run dev

# First deploy
npx wrangler login
npx wrangler deploy
npx wrangler secret put OPENROUTER_API_KEY        # paste the key at the prompt
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT < key.json    # then delete key.json

# Replace the key: run `secret put` again. Undo a deploy: npx wrangler rollback
```

Until both secrets are set, nothing is translated. `DEV_TOKEN` is optional: it lets debug builds in, so delete it when it isn't needed (`npx wrangler secret delete DEV_TOKEN`).

## Alerts

`src/alerts.ts` emails the owner when translation breaks. It does so at once when OpenRouter refuses the key (limit or credit used up) or the Worker crashes, and after repeated failures of OpenRouter, Google's check or the quota, or repeatedly refused app checks. Each kind then stays quiet for 6 or 24 hours. Emails never hold the user's text or IP address.

The address is the `ALERT_TO` secret, because this repo is public. It must be verified in Cloudflare Email Routing. If the Worker can't be reached at all, it can't send anything.
