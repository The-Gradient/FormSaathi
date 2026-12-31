# FormSaathi

Free tools that help Indian students and exam aspirants prepare photos, signatures and PDFs for online
application forms. No login, no payment, no watermark. An independent site, not connected to any government body.

**Status:** the five file tools and the Form Agent below work. The full Notification Reader (dates, eligibility, fees and
questions) is not built yet.

| Tool | Page |
| --- | --- |
| Form Agent: prepare files from an exam notification | `/form-agent` |
| Compress an image to a KB limit | `/compress-image` |
| Resize in px, cm, mm or inches, with DPI | `/resize-image` |
| Images to PDF | `/images-to-pdf` |
| PDF to JPG or PNG | `/pdf-to-images` |
| Compress a PDF, or bring it under a KB limit | `/compress-pdf` |

## How it fits together

- `frontend/`: Next.js static export. All file processing happens in the browser, mostly in Web Workers.
  - `src/models/`: data and file processing, with no React. `tools.ts` has the names, help text and SEO text for every
    tool, `targetSize.ts` finds the best quality for a KB limit, and `workers/` has the jobs that run in workers.
  - `src/controllers/`: React hooks that hold each tool's state, respond to the user and call the models.
  - `src/views/`: components that only display what the controllers give them.
  - `src/app/`: Next.js routes. Each page picks the view to show. Next.js requires this folder name.
  - `nginx.conf`: serves the site, forwards `/api/` and sets a security policy that stops pages from sending data to
    any other site.
- `backend/app/`: FastAPI, with Redis.
  - `models/`: data access and logic. `controllers/`: routes. `views/`: the shape of each response.

## How the Form Agent works

1. The visitor uploads a notification PDF. `backend/app/worker.py` reads its text, using OCR in
   English and Hindi for scanned pages. It sends the pages about uploads to the AI, and gets back the rules for each file with quotes. The PDF is then deleted.
   Everyone who uploads the same notification shares one reading of it. The file is recognised by its hash, and by its
   text if the file differs, so the AI reads each notification once. Shared readings skip the daily limit.
2. Code checks that each quote is on its page and contains the stated numbers. Anything else shows "Please verify".
   Rules from scanned pages get a separate warning, because OCR can misread a digit.
3. The visitor corrects the rules if needed and adds files. The browser sends measurements only, never the files or
   their names.
4. `backend/app/models/planner.py` plans the usual steps in code, without the AI. The API sends them as tool calls, the
   browser runs them with the FormSaathi tools, and it sends back new measurements.
   If a file still fails a check and a tool might fix it, the AI plans further steps in the same way. The API refuses any
   call that breaks the confirmed rules. If the AI is unavailable, the finished files are still returned.
5. Code, not the AI, decides whether each file passes.

| Request | Purpose |
| --- | --- |
| `POST /api/v1/agent/sessions` | Upload a notification, get a session id |
| `GET /api/v1/agent/sessions/{id}` | Reading status, then the rules |
| `POST /api/v1/agent/sessions/{id}/run` | Start the agent with rules and measurements, get tool calls |
| `POST /api/v1/agent/sessions/{id}/results` | Return tool results, get more calls or the final message |

The tools are defined in `backend/app/models/agent_tools.py` and run by `frontend/src/models/agentTools.ts`. To use
a third AI provider, implement `LLMProvider` in `backend/app/models/llm.py`.

The AI is Google's `gemini-helium` by default, or Claude if you set `LLM_PROVIDER=anthropic`. Name the one you use in
your privacy policy:

- **Gemini:** requests ask Google not to store the conversation. Use a paid key for a public site. The free tier allowed
  only 20 `gemini-helium` requests a day in December 2026, and Google can use what you send to improve its products.
- **Claude:** if a safety filter declines a request, another Claude model answers. Claude Opus 5.6 needs 30-day data
  retention at Anthropic.

## Run with Docker

```
cp .env.example .env
docker compose up --build
```

Set `LLM_API_KEY` in `.env` to switch the Form Agent on. The file tools work without it.

Open http://localhost:8080. The API health check is at http://localhost:8080/api/v1/health.

## Run for development

You need Node 22.13 or later and [uv](https://docs.astral.sh/uv/), which installs Python 3.12 itself.

Frontend, at http://localhost:3000:

```
cd frontend
npm ci
npm run dev
```

API, at http://localhost:8000/api/docs. The health check reports 503 until Redis is running:

```
cd backend
uv sync
uv run uvicorn app.main:create_app --factory --reload
```

To read scanned PDFs, put `eng.traineddata` and `hin.traineddata` from
[tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) in `backend/tessdata/`. Docker installs them for you. The
OCR tests are skipped without them.

### Run the whole site without Docker or Redis

This runs the API and worker together with an in-memory Redis, so stored data is lost when it stops. Put `LLM_API_KEY` in
`.env` first. In one terminal:

```
cd backend
uv run python dev.py
```

In another, build and serve the site (PowerShell):

```
cd frontend
npm run build
$env:API_URL="http://127.0.0.1:8000"; npm start
```

Open http://localhost:3000/form-agent.

### Run each part separately

You need Redis, `LLM_API_KEY` and `ALLOWED_ORIGINS=http://localhost:3000` in `.env`, and
`NEXT_PUBLIC_API_URL=http://localhost:8000` in `frontend/.env.local`. Start the API as above, `npm run dev` in
`frontend`, and the worker in `backend`:

```
uv run python -m app.worker
```

## Tests

```
cd frontend
npm run lint
npm run typecheck
npm test
npx playwright install webkit
npm run build
npm run test:e2e
```

The browser tests run against the built site, so build first. They need Google Chrome and uv
installed. They use the real API with an in-memory Redis and a scripted AI, so they need no key.

```
cd backend
uv run ruff check .
uv run pytest
```

## Deploy

1. On a server with Docker, copy this folder and create `.env` from `.env.example`.
2. Run `docker compose up --build -d`.
3. Put a reverse proxy that handles HTTPS, such as Caddy or a cloud load balancer, in front of `SITE_PORT`. Allow
   request bodies of at least 26 MB for the Form Agent, and wait
   up to 4 minutes for a response.
4. Check that `/api/v1/health` returns `{"status":"ok","redis":"ok"}`.

Redis and the API are not exposed outside Docker's network. Keep it that way.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `SITE_PORT` | `8080` | Port the site is served on |
| `ALLOWED_ORIGINS` | empty | Other sites allowed to call the API, separated by commas |
| `LOG_LEVEL` | `INFO` | API log detail |
| `LLM_API_KEY` | empty | AI provider key. Server only. The Form Agent is off without it. |
| `LLM_PROVIDER`, `LLM_MODEL` | `gemini`, `gemini-helium` | Which AI to use. The provider can also be `anthropic`. |
| `LLM_INPUT_PRICE`, `LLM_OUTPUT_PRICE` | `1.5`, `7.5` | US dollars per million tokens, used for the spending cap |
| `DAILY_SPEND_CAP_USD` | `5` | The agent pauses until the next UTC day after this much |
| `PDFS_PER_DAY`, `AGENT_RUNS_PER_DAY` | `5`, `20` | Limits for each IP address. Only new notifications and runs that need the AI count. |
| `RETENTION_DAYS` | `7` | Days after their last use that extracted rules are kept |
| `OCR_MAX_PAGES`, `OCR_THREADS` | `60`, `2` | Scanned pages allowed in one PDF, and how many are read at once |
| `TESSDATA_DIR` | `tessdata` | Folder with the OCR language data. The Docker image sets its own. |
| `TRUST_PROXY` | `false` | Use `X-Real-IP` for limits. Compose sets it to true, because nginx sets that header. |
| `REDIS_URL` | `redis://localhost:6379/0` | Used when running the API without Docker. Compose sets its own value. |
