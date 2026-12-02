# Hirely AI

A professional network where AI runs the first interview.

Post jobs, apply, and keep a network of people and companies. Applicants are screened with a timed MCQ, a 5-minute voice interview, or an AI interview graded against the job description.

Live site: [hire-excellence.n1m35h.in](https://hire-excellence.n1m35h.in)

## Features

- Jobs: post, apply, and track applicants
- MCQ tests, hand-written or AI-generated, with a server-side timer and grading
- 5-minute LiveKit voice interviews, graded against the job
- AI interviews graded against the job description
- Connections, follows, and a realtime feed
- Resume import from a PDF
- Company pages verified by work email, one page per domain

## Quick start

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

The LiveKit agent is documented in [voice-agent/README.md](voice-agent/README.md).

`npm test` runs the tests. `npm run typecheck` typechecks. `npm run deploy` builds, applies remote D1 migrations, and deploys.

## Stack

Next.js 16 and React 19, Tailwind CSS 4, [vinext](https://github.com/cloudflare/vinext) on Cloudflare Workers (D1, R2, KV, Durable Objects, Queues). Clerk, Amazon Bedrock, Resend, LiveKit, Phonic. Tests use Vitest.

## Docs

[docs/README.md](docs/README.md)
