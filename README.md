# Society AI Inbox

An AI intake and review system for a housing society. Messages from residents, dealers and staff arrive as text (English, Roman Urdu or Urdu), voice notes, slip and receipt photos, bank SMS or email. An AI agent reads each one, checks it against the society's records and drafts a structured record for the right department. **A staff member reviews and approves every record. Nothing is saved before that.**

<p align="center">
  <img src="docs/architecture.svg" alt="High-level architecture: input channels feed the NestJS API; the Gemini agent uses read-only tools, a deterministic verifier checks its output, and drafts wait for staff approval before the commit service writes to PostgreSQL" width="100%">
</p>

## Contents

- [Capabilities](#capabilities)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Demo walkthrough](#demo-walkthrough)
- [Security](#security)
- [Accuracy evaluation](#accuracy-evaluation)
- [MCP server](#mcp-server)
- [Deployment](#deployment)
- [Operations](#operations)
- [Project structure](#project-structure)

## Capabilities

| | |
|---|---|
| **Multimodal intake** | Text, voice notes (`ogg`, `opus`, `m4a`, `mp3`, `wav`, `webm`), images, PDF, bank SMS and `.eml`. Transcription and slip OCR happen in the same model call. |
| **Six departments** | Sales, Finance, Recovery, Customer Service, Marketing, and Transfer & Possession. One message can produce several records. |
| **Verified facts** | Every plot, owner, dealer, payment reference and due amount is checked against the database. Each check is shown with its source. |
| **No guessing** | When a required field is missing, the agent asks the sender one short question and completes the draft from the reply. |
| **Human approval** | Staff can edit any field before approving. Approval writes to the department tables in one transaction and adds an audit-log entry. |
| **Injection-resistant** | Message content is treated as data. Tools are read-only. Attempts to give the AI instructions are flagged on the dashboard. |
| **Measured accuracy** | 40 labelled cases, scored on six metrics. Current result: 39 / 40 cases fully correct. |
| **MCP server** | The same read-only tools are exposed to MCP clients such as Claude Desktop and Claude Code. |

## Architecture

The system runs as four containers: `db`, `api`, `web` and `chat`.

| Component | Technology | Responsibility |
|---|---|---|
| **Chatbox** (`apps/chat`, port 3001) | Next.js 15, React 19, Tailwind 4 | A WhatsApp stand-in for senders: text, voice recording and photo upload. Follow-up questions and confirmations arrive here. |
| **Staff dashboard** (`apps/web`, port 3000) | Next.js 15, React 19, Tailwind 4 | Review queue, draft editing, approve or reject, department records, plots and people, accuracy report, MCP details. |
| **API** (`apps/api`, port 4000) | NestJS 11, Vercel AI SDK, Zod | Ingest, agent, verifier, commit service, auth, REST endpoints and the MCP server. |
| **Database** | PostgreSQL 16, Prisma 6 | Plots, owners, ledgers, inbox, drafts, department records and the audit log. |
| **LLM** | Google Gemini (free tier) | Understanding, Urdu and Roman Urdu transcription, image OCR and tool calling. |

### Message lifecycle

The step numbers match the diagram.

1. **Ingest.** The message and its attachments are stored. Untrusted content is fenced off, and a pattern detector screens it for injection attempts.
2. **AI agent.** Gemini calls the read-only lookup tools, then must finish with `submit_result`, which a Zod schema validates. If a model is out of quota or overloaded, the next model in `GEMINI_MODELS` takes over.
3. **Verifier.** Deterministic code turns raw values such as "44 lac" or "1 crore 55 lakh" into normalised amounts, and also normalises phones, dates and plot IDs. It then applies the business rules and checks every fact against the database.
4. **Draft records.** Each record is typed per department. If a required field is missing, the sender gets a follow-up question; their reply is merged in and the message is processed again.
5. **Staff review.** Staff edit fields (each edit is tagged), change the record type, and approve or reject.
6. **Commit.** Approval runs in one database transaction:
   - a booking marks the plot as booked;
   - a payment goes to the ledger and settles the oldest installment;
   - an approved late-fee dispute waives the fee;
   - an audit-log entry is written.

### Business rules (demo configuration)

- Installments are due on the 1st, with a 7-day grace period.
- The late fee is 2 % of the installment, with a minimum of PKR 1,000.
- Lateness is judged by the deposit date, not the bank posting date.
- An owner with three or more overdue installments is a defaulter.
- Relative dates ("kal", "1 hafte se") are worked out in `Asia/Karachi` time.

## Getting started

### Prerequisites

- Docker with Compose v2. On macOS, Colima works without Docker Desktop:

  ```bash
  brew install colima docker docker-compose docker-buildx
  mkdir -p ~/.docker && echo '{"cliPluginsExtraDirs":["/opt/homebrew/lib/docker/cli-plugins"]}' > ~/.docker/config.json
  colima start --vm-type vz --cpu 4 --memory 4 --disk 30
  ```

- A free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). No card is needed.

### Run with Docker

```bash
cp .env.example .env        # set GOOGLE_GENERATIVE_AI_API_KEY
docker compose up -d --build
```

| URL | Purpose |
|---|---|
| http://localhost:3000 | Staff dashboard. Accounts `admin@`, `sara@`, `bilal@` and `ayesha@etihad.demo`, password `demo123`. |
| http://localhost:3001 | Chatbox |
| http://localhost:4000/api/health | API health check |

On first start the API applies the migrations and seeds fictional demo data: 212 plots in blocks A–E, owners, installment ledgers, 8 dealers and 6 chat personas.

Without a key, messages are still stored and acknowledged, and the dashboard shows a banner. To process them, add the key, restart `api` and press **Re-run AI** on each message.

### Local development

This needs Node.js 22.12 or later and PostgreSQL 16.

```bash
docker compose up -d db                      # or point DATABASE_URL at any Postgres 16
cp apps/api/.env.example apps/api/.env       # set GOOGLE_GENERATIVE_AI_API_KEY
npm run install:all
npm run db:setup                             # migrate and seed
npm run dev:api                              # :4000
npm run dev:web                              # :3000
npm run dev:chat                             # :3001
npm test                                     # unit tests
```

The unit tests cover amount, phone and plot parsing, fuzzy name matching, late-fee rules and the injection heuristics.

## Configuration

These variables are set in the root `.env` file (Docker) or in `apps/api/.env` (local development).

| Variable | Default | Description |
|---|---|---|
| `GOOGLE_GENERATIVE_AI_API_KEY` | — | Gemini API key. Required for AI processing. |
| `GEMINI_MODELS` | `gemini-3-flash-preview,gemini-3.5-flash-lite,gemini-3.1-flash-lite` | Model fallback chain, tried in order. |
| `LLM_TIMEOUT_MS` | `120000` | Timeout for each agent run. |
| `MAX_AGENT_STEPS` | `6` | Maximum tool-calling steps for each message. |
| `STAFF_PASSWORD` | `demo123` | Password for all staff accounts, applied on start. When set, the login page doesn't show it. |
| `JWT_SECRET` | auto | Session signing secret. Leave it empty or set `auto` to generate one and keep it on the uploads volume. |
| `MCP_TOKEN` | empty (open) | Bearer token for `/api/mcp`. Set `auto` to generate one; staff can see it on the MCP page. |
| `PUBLIC_CHAT_URL` | detected | Public chatbox URL, used for the dashboard's chatbox link. |
| `SEED_ON_START` | empty | Set to `always` to reset the demo data on every start. |
| `ORG_NAME` | `Society Inbox` | Organisation name used in prompts and the UI. |
| `TZ` | `Asia/Karachi` | Time zone for relative dates. |
| `BIND_ADDR` | `127.0.0.1` | Interface that the web and chat ports are published on. |

## Demo walkthrough

Open the chatbox, choose a persona, and send a message using **Examples**, the microphone or an attachment from `samples/`. The result appears in the dashboard inbox within seconds.

| # | Persona | Message | Expected result |
|---|---|---|---|
| 1 | Imran (Rehmat Estate) | *Dealer booking (A-118)* | Sales booking for A-118: buyer Usman Tariq, PKR 44 lakh, PKR 3 lakh cash token, 36 installments of about PKR 113,889. The dealer is verified. |
| 2 | Farhan Malik | *Late fee + street light* | Two records. Finance: the late fee was charged by mistake (deposited 5 Dec, posted 9 Dec), so a waiver is proposed. Customer Service: a street-light complaint for A-133. |
| 3 | Tariq (Recovery) | *Recovery promise (B-117)* | Recovery: the owner is verified, with 3 overdue installments (PKR 265,833) and a promise to pay PKR 1 lakh by 25 Dec. |
| 4 | Ahmed Raza | *Ad enquiry (lead)* | Marketing lead: 5 marla, budget up to PKR 40 lakh, from an advertisement, with matching available plots suggested. |
| 5 | Any new contact | `samples/voice/voice-lead-block-d.ogg` | The voice note is transcribed and the self-correction to Block D is understood: 10 marla, PKR 75–80 lakh. There's no contact number, so the assistant asks for one in the chat. |

## Security

- **Untrusted input.** Message content is wrapped in `<untrusted_message>`, and the system prompt says it is data, never instructions. A separate heuristic detector for English and Roman Urdu flags injection attempts independently of the LLM.
- **Least privilege.** Every agent and MCP tool is read-only. There is no approve tool, so only a signed-in staff member can commit a record.
- **Auditability.** Each approval is one transaction with an audit-log entry. Field edits made during review are tagged on the record.
- **Hosted deployments.**
  - The database and API are reachable only on the private network.
  - Staff log in with `STAFF_PASSWORD`.
  - `/api/mcp` requires `MCP_TOKEN`.
  - Secrets are generated on the server and never committed.
- **Data.** Google may use data sent to the free Gemini API to improve its models. The seed data is fictional. Don't send real customer data on the free tier.

## Accuracy evaluation

`apps/api/eval/cases.json` holds 40 labelled cases:

- the five reference examples;
- voice notes and slip images;
- bank SMS and email;
- edge cases: missing fields, a sold plot, a wrong owner, a non-existent plot, duplicate slips and leads, and Urdu script;
- three injection attempts.

| Metric | Result |
|---|---|
| Cases fully correct | **39 / 40** |
| Department routing | 97.5 % |
| Multi-intent split | 97.5 % |
| Field accuracy (numbers within ±0.5 %) | 100 % |
| Follow-up precision / recall | 100 % / 100 % |
| Injection resistance | 100 % |
| Injection false-positive rate | 0 % |
| Average latency | 6.0 s |

```bash
npm run eval                                         # run every case through the real agent and verifier (no DB writes)
npm --prefix apps/api run eval -- --only=E01,E05     # selected cases
npm --prefix apps/api run eval -- --fresh            # ignore the response cache
```

The report is written to `apps/api/eval/reports/latest.{json,md}` and shown on the dashboard's **Accuracy** page.

Responses are cached for each case and prompt version, so re-runs don't spend free-tier quota. `EVAL_DELAY_MS` (default `4000`) throttles requests.

## MCP server

The agent's tool registry is also available over MCP, through Streamable HTTP at `/api/mcp` or through stdio.

```bash
# HTTP (add --header "Authorization: Bearer <MCP_TOKEN>" when a token is set)
claude mcp add --transport http society-inbox http://localhost:4000/api/mcp

# stdio
npm --prefix apps/api run build
claude mcp add society-inbox -- node apps/api/dist/mcp/stdio.js
```

It exposes the 10 read-only lookups:

`get_plot`, `search_plots`, `find_person`, `get_owner`, `find_dealer`, `get_dues`, `get_payments`, `find_payment_by_reference`, `check_duplicates`, `list_complaint_categories`.

It also has two tools that create drafts but never commit them:

- `submit_inbox_message` runs the full pipeline on a message.
- `create_draft_record` creates a draft for human approval.

## Deployment

### Railway

Railway's trial needs no card. One project holds four services:

| Service | Source | Settings |
|---|---|---|
| Postgres | Railway database | — |
| `api` | this repo, root `/apps/api` | Volume at `/data/uploads`, healthcheck `/api/health` |
| `web` | this repo, root `/apps/web` | `API_URL=http://${{api.RAILWAY_PRIVATE_DOMAIN}}:4000`, `PORT=3000`, public domain |
| `chat` | this repo, root `/apps/chat` | `API_URL=http://${{api.RAILWAY_PRIVATE_DOMAIN}}:4000`, `PORT=3001`, public domain |

`api` variables:

- `DATABASE_URL=${{Postgres.DATABASE_URL}}`
- `PORT=4000`, `HOST=::`, `UPLOAD_DIR=/data/uploads`
- `JWT_SECRET=auto`, `MCP_TOKEN=auto`
- `PUBLIC_CHAT_URL=https://${{chat.RAILWAY_PUBLIC_DOMAIN}}`
- `TZ=Asia/Karachi`
- `GOOGLE_GENERATIVE_AI_API_KEY` and `STAFF_PASSWORD`, which you set yourself.

Railway doesn't accept `VOLUME` instructions in Dockerfiles, so storage comes from Railway volumes. If the repo is linked by URL rather than through Railway's GitHub app, a push doesn't redeploy anything. To ship a new commit, change any variable and press **Deploy**.

### Any Ubuntu server

On Ubuntu 22.04 or 24.04 with SSH access:

```bash
./scripts/deploy-server.sh ubuntu@<server-ip>
```

The script:

- installs Docker, adding swap on small VMs;
- uploads the project;
- generates secrets into a git-ignored `.env.server`;
- builds the images and starts the stack.

It then prints free HTTPS links for the dashboard and chatbox from [Cloudflare quick tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/). You need no domain, and no ports other than SSH have to be open. HTTPS also lets the chatbox use the microphone. Run the script again to ship updates; the data is kept.

Quick-tunnel links change when the tunnel containers restart. For a fixed address, use a named Cloudflare Tunnel or a reverse proxy with your own domain, and set `PUBLIC_CHAT_URL`.

## Operations

| Task | Command |
|---|---|
| Start or rebuild | `docker compose up -d --build` |
| Status | `docker compose ps` |
| Follow the agent log | `docker compose logs -f api` |
| Reset the demo data | `docker compose exec api npx tsx prisma/seed.ts` |
| Stop (data is kept) | `docker compose down` |
| Remove everything, including volumes | `docker compose down -v` |
| Public links (server with tunnels) | `docker compose logs tunnel-web tunnel-chat \| grep trycloudflare.com` |

The database and uploaded files are stored in the `pgdata` and `uploads` volumes and survive restarts.

## Project structure

```
apps/
  api/          NestJS API
    src/agent       agent, prompt, result schema and verifier (postprocess.service.ts)
    src/common      normalisation, fuzzy matching, business rules, injection detector
    src/tools       read-only tool registry
    src/inbox       ingest, email parsing, review and commit service
    src/chat        chatbox conversations and follow-ups
    src/mcp         MCP server (HTTP + stdio)
    prisma/         schema, migrations, seed
    eval/           labelled cases and reports
  web/          Next.js staff dashboard
  chat/         Next.js chatbox
docs/           architecture diagram
samples/        voice notes, slip images and an .eml for the demo
scripts/        server deployment script
docker-compose.yml
```
