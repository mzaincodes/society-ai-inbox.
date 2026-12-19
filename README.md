# Society AI Inbox

An AI inbox for a housing society. Every incoming message is read by an agent. That includes WhatsApp-style text (English and Roman Urdu), voice notes, photos of receipts and deposit slips, bank SMS and email. The agent checks the facts against the society's records and drafts a structured record for the right department. **A staff member reviews, fixes and approves it. Nothing is saved before that.**

| App | URL | What it is |
|---|---|---|
| **Staff dashboard** (Next.js) | http://localhost:3000 | Review queue, draft records, approve/reject, department records, plots & people, accuracy report, MCP info |
| **Chatbox** (Next.js) | http://localhost:3001 | WhatsApp stand-in for senders: text, **voice-note recording**, photo/audio upload. Follow-up questions arrive here |
| **API + MCP** (NestJS) | http://localhost:4000/api | REST API, agent, tool registry, MCP server at `/api/mcp` (also stdio) |

Demo logins (password `demo123`; any user can approve): `admin@etihad.demo`, `sara@etihad.demo`, `bilal@etihad.demo`, `ayesha@etihad.demo`.

---

## Quick start (Docker)

```bash
cp .env.example .env          # paste a free Gemini key: https://aistudio.google.com/apikey
docker compose up --build
```

On first start the API applies the migrations and seeds demo data: 212 plots in blocks A–E, owners, ledgers, 8 dealers and chat personas. Open the chatbox on :3001, pick a persona, tap **Examples** or record a voice note, then review the result on :3000.

> Without a key the system still runs. Messages are stored, the sender gets a "received" reply, and the dashboard shows a banner. Add the key, restart the `api` service and press **Re-run AI** on any message.

### Docker on macOS (no Docker Desktop needed)

```bash
brew install colima docker docker-compose docker-buildx
mkdir -p ~/.docker && echo '{"cliPluginsExtraDirs":["/opt/homebrew/lib/docker/cli-plugins"]}' > ~/.docker/config.json
colima start --vm-type vz --cpu 4 --memory 4 --disk 30     # run again after a reboot
```

### Everyday commands

| Task | Command |
|---|---|
| Start / rebuild after code changes | `docker compose up -d --build` |
| Status | `docker compose ps` |
| Follow the API / agent log | `docker compose logs -f api` |
| Stop (data is kept) | `docker compose down` |
| Reset the demo data | `docker compose exec api npx tsx prisma/seed.ts` |
| Wipe everything, including uploads | `docker compose down -v` |

The database and uploaded voice notes and images live in the `pgdata` and `uploads` volumes, so they survive restarts. Containers run on Pakistan time (`TZ=Asia/Karachi`), so "kal" and "1 hafte se" are worked out from local dates.

## Local development (without Docker)

Requires Node ≥ 22.12 and PostgreSQL 16.

```bash
docker compose up -d db                       # or any Postgres; set DATABASE_URL accordingly
cp apps/api/.env.example apps/api/.env        # add GOOGLE_GENERATIVE_AI_API_KEY
npm run install:all
npm run db:setup                              # migrate + seed
npm run dev:api    # :4000
npm run dev:web    # :3000
npm run dev:chat   # :3001
npm test           # unit tests: amount/phone/plot parsing, fuzzy names, late-fee rules, injection heuristics
```

---

## How it works

```
 Chatbox (:3001) ─┐                                       ┌─► Draft records (ProposedRecord)
 SMS / email /    ├─► InboxMessage ─► Agent (Gemini) ──┐  │       │  staff edits / approves / rejects
 manual intake ───┘     + attachments   │  tool calls  │  │       ▼
                                        ▼              │  │   CommitService (transaction + audit log)
                               Tool registry (read-only)  │       │
                               get_plot · search_plots ·  │       ▼
                               find_person · get_owner ·  │   Department tables: Booking, PaymentRecord,
                               find_dealer · get_dues ·   │   FinanceQuery, RecoveryCase, Complaint, Lead,
                               get_payments · …           │   TransferRequest, PossessionRequest
                                        │                 │
                                        ▼                 │
                    submit_result (zod-validated) ─► Verifier (deterministic) ─┘
                                                   normalise amounts/phones/dates/plot ids,
                                                   DB checks, late-fee rules, duplicates,
                                                   required-field follow-up questions
```

1. **Ingest.** Text, audio (`ogg/opus/m4a/mp3/wav/webm`), images, PDF, bank SMS and `.eml` go in. Gemini reads images and audio natively: Urdu and Roman Urdu transcription and slip OCR happen in the same call.
2. **Agent.** It runs Vercel AI SDK `generateText` with `toolChoice: 'required'`. It looks things up in parallel, then must finish by calling `submit_result`, which is checked against a zod schema. One message can produce several records, for example a late-fee dispute plus a street-light complaint. Models fall back in order: `gemini-3-flash-preview` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`. Each has its own free daily quota. A model that runs out of quota or is overloaded is skipped for a while, and every run has a timeout (`LLM_TIMEOUT_MS`, default 120 s).
3. **Verifier.** The LLM returns *raw* amount text such as "44 lac" or "1 crore 55 lakh". Deterministic code turns that into numbers. It also checks every fact against the DB:
   - Is the plot available, and does the size match?
   - Does the owner on file match the name in the message?
   - Is the dealer or agent registered?
   - Is the slip reference already in the ledger?
   - Do the installment dues and late-fee rules hold up?
   - Is this a duplicate lead?

   Each check is shown on the record card with its source.
4. **Follow-ups.** If a required field is missing, the agent asks one short question. It never guesses. The question goes to the sender in the chatbox, or it appears on the dashboard for SMS, email and manual intake. The sender's reply is merged and the message is re-processed. Earlier drafts are superseded.
5. **Review.** Staff edit any field (each edit is tagged), change the record type, then **Approve & save** or **Reject**. Only approval writes to the department tables. Approval runs in one transaction and writes an audit-log entry. Bookings mark the plot booked. Payments go to the ledger and pay the oldest installment. A late-fee dispute that is approved waives the fee.

### Business rules (demo)
- Installments are due on the **1st** with a **7-day grace** period. The late fee is **2%** of the installment, minimum **PKR 1,000**.
- Lateness is judged by the **deposit date**, not the bank posting date. That's why the brief's example 2 (deposited 5 Dec, posted 9 Dec) is flagged as a late fee charged by mistake.
- A **defaulter** has 3 or more overdue installments.

### Prompt-injection defence
- Message content is wrapped in `<untrusted_message>` and the system prompt says it is data, never instructions.
- A heuristic detector (English and Roman Urdu patterns) flags attempts independently of the LLM.
- Every tool is **read-only**.
- Nothing is written without a human approval. There is no approve tool, not even over MCP.
- Flagged messages show a red banner and are counted on the dashboard.

---

## Accuracy evaluation

`apps/api/eval/cases.json` holds **40 labelled cases**:
- the 5 examples from the brief
- voice notes and slip images from `samples/`
- bank SMS and emails
- missing fields, a sold plot, a wrong owner and a non-existent plot
- duplicate slips and leads
- Urdu script
- three injection attempts

```bash
npm run eval                                   # builds the API, runs every case through the real agent + verifier (no DB writes)
npm --prefix apps/api run eval -- --only=E01,E05
npm --prefix apps/api run eval -- --fresh      # ignore the response cache
```

The runner scores six things:
- department routing
- multi-intent split
- field-level accuracy (numbers within ±0.5%)
- follow-up precision and recall
- injection resistance
- injection false-positive rate

It writes `apps/api/eval/reports/latest.{json,md}`, and the dashboard's **Accuracy** page shows the report. Results are cached per case and prompt version, so re-runs don't spend free-tier quota. `EVAL_DELAY_MS` (default 4000) throttles requests.

## MCP server

The tool registry the agent uses is also exposed over MCP:

```bash
# HTTP (streamable, stateless): http://localhost:4000/api/mcp   (optional bearer: MCP_TOKEN)
claude mcp add --transport http society-inbox http://localhost:4000/api/mcp
# stdio
npm --prefix apps/api run build
claude mcp add society-inbox -- node apps/api/dist/mcp/stdio.js
```

It exposes the 10 read-only lookups, plus two more tools:
- `submit_inbox_message` runs the full pipeline and produces drafts.
- `create_draft_record` creates a draft for human approval.

## Demo script (the brief's 5 examples)

| # | Chatbox persona | Send | You should see |
|---|---|---|---|
| 1 | Imran (Rehmat Estate) | Examples → *Dealer booking (A-118)* | Sales · Booking A-118, Usman Tariq +923214455667, 44 lac, 3 lac cash token, 36 months (≈ PKR 113,889/month), dealer verified |
| 2 | Farhan Malik | *Late fee + street light* | **2 records**. Finance: late fee charged by mistake (deposited 5 Dec, posted 9 Dec), proposes waiver. Complaints: street light, A-133 |
| 3 | Tariq (Recovery) | *Recovery promise (B-117)* | Recovery: owner verified, 3 overdue (PKR 265,833), promise 1 lakh by 25 Dec plus remainder in January (approximate) |
| 4 | Ahmed Raza | *Ad enquiry (lead)* | Marketing: lead, 5 marla, ≤ 40 lac, source advertisement, callback, with matching available plots suggested |
| 5 | Ahmed Raza / new contact | attach `samples/voice/voice-lead-block-d.ogg` or record your own | Transcript; lead **Block D** (the self-correction is understood), 10 marla, 75–80 lac. If there's no contact number, the assistant **asks in the chat**. Reply and the draft completes |

## Deploying for testing

The stack runs on any Ubuntu 22.04 or 24.04 server with SSH; nothing else needs installing first. One command from your machine does everything:

```bash
./scripts/deploy-server.sh ubuntu@<server-ip>
```

The script:
- installs Docker (adding swap on small VMs);
- uploads the project;
- creates the server secrets in a local, git-ignored `.env.server`: the staff password, MCP token, database password and JWT secret;
- builds the images and starts the stack.

It prints two free HTTPS links from [Cloudflare quick tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/), one for the dashboard and one for the chatbox. Because of these links:
- you don't need a domain;
- no firewall ports need opening apart from SSH;
- the chatbox's voice-recording button works, since browsers need HTTPS for the microphone.

Run the same command again to ship code changes. The data is kept.

| On the server (`cd society-inbox`) | Command |
|---|---|
| Show the public links | `sudo docker compose logs tunnel-web tunnel-chat \| grep trycloudflare.com` |
| Status / logs | `sudo docker compose ps` · `sudo docker compose logs -f api` |
| Reset the demo data | `sudo docker compose exec api npx tsx prisma/seed.ts` |
| Stop | `sudo docker compose --profile tunnel down` |

On a public server:
- The database and API listen only inside the server.
- `/api/mcp` needs `Authorization: Bearer <MCP_TOKEN>`.
- Staff log in with `STAFF_PASSWORD`. The login page lists the accounts but not the password.

Quick-tunnel links change if the tunnel containers restart, for example after a server reboot. Run the "show the public links" command to get the new ones. For a fixed address, use a named Cloudflare Tunnel or put Caddy in front with your own domain, and set `PUBLIC_CHAT_URL`.

Set `SEED_ON_START=always` to reset the demo data on every restart.

### Railway (no card needed)

One Railway project holds four services:

| Service | Source | Settings |
|---|---|---|
| Postgres | Railway database | — |
| `api` | this repo, root `/apps/api` | volume at `/data/uploads`, healthcheck `/api/health`, variables below |
| `web` | this repo, root `/apps/web` | `API_URL=http://${{api.RAILWAY_PRIVATE_DOMAIN}}:4000`, `PORT=3000`, public domain |
| `chat` | this repo, root `/apps/chat` | `API_URL=http://${{api.RAILWAY_PRIVATE_DOMAIN}}:4000`, `PORT=3001`, public domain |

`api` variables:
- `DATABASE_URL=${{Postgres.DATABASE_URL}}`
- `PORT=4000`, `HOST=::`, `UPLOAD_DIR=/data/uploads`, `TZ=Asia/Karachi`
- `JWT_SECRET=auto` and `MCP_TOKEN=auto`. Both are generated and kept on the volume. The MCP page shows the token to signed-in staff.
- `PUBLIC_CHAT_URL=https://${{chat.RAILWAY_PUBLIC_DOMAIN}}`
- `GOOGLE_GENERATIVE_AI_API_KEY` and `STAFF_PASSWORD`, which you add yourself.

If the repo is linked by URL rather than through Railway's GitHub app, a push doesn't redeploy anything. To ship a new commit, change any variable and press **Deploy**.

> **Free-tier note:** Google may use data sent to the free Gemini API to improve its models. The seed data is fictional. Don't send real customer data on the free tier.

## Repository layout

```
apps/api     NestJS API: agent, tools, verifier, inbox, chat, auth, MCP, Prisma schema + seed, eval runner
apps/web     Next.js staff dashboard
apps/chat    Next.js chatbox (WhatsApp stand-in)
samples/     voice notes, slip images and an .eml for the demo
REQUIREMENTS.md   requirements and decisions
```
