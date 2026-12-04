# Setup

```bash
git clone https://github.com/GitNimay/HirelyAi.git
cd HirelyAi
npm install
npm run db:migrate:local
npm run dev
```

`npm run dev` serves [localhost:3000](http://localhost:3000).

Create `.env.local` with:

- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SECRET`
- `BEDROCK_API_KEY`, `BEDROCK_MODEL`, `BEDROCK_BASE_URL`
- `RESEND_API_KEY`, `MAIL_FROM`
- `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_URL`, `LIVEKIT_AGENT_NAME`, `INTERVIEW_AGENT_SECRET`
- `TURNSTILE_SECRET`, `PHONIC_API_KEY`

`JUDGE0_KEY` is optional. Point the D1 and KV ids in `wrangler.jsonc` at your own Cloudflare account.

The LiveKit agent is documented in [voice-agent/README.md](../voice-agent/README.md).

`npm test` runs the tests. `npm run typecheck` typechecks. `npm run deploy` builds, applies remote D1 migrations, and deploys.
