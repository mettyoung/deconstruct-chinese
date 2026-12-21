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
