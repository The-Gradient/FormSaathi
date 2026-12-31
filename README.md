# FormSaathi

Free tools that help Indian students and exam aspirants prepare photos, signatures and PDFs for online
application forms. No login, no payment, no watermark. An independent site, not connected to any government body.

**Status: Phase 1 of 4.** The five file tools below work. The Notification Reader (Phase 2) is not built yet, so the
API has only a health check.

| Tool | Page |
| --- | --- |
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

## Run with Docker

```
cp .env.example .env
docker compose up --build
```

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

The browser tests run against the built site, so build first. They need Google Chrome installed.

```
cd backend
uv run ruff check .
uv run pytest
```

## Deploy

1. On a server with Docker, copy this folder and create `.env` from `.env.example`.
2. Run `docker compose up --build -d`.
3. Put a reverse proxy that handles HTTPS, such as Caddy or a cloud load balancer, in front of `SITE_PORT`. Allow
   request bodies of at least 26 MB for the Notification Reader.
4. Check that `/api/v1/health` returns `{"status":"ok","redis":"ok"}`.

Redis and the API are not exposed outside Docker's network. Keep it that way.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `SITE_PORT` | `8080` | Port the site is served on |
| `ALLOWED_ORIGINS` | empty | Other sites allowed to call the API, separated by commas |
| `LOG_LEVEL` | `INFO` | API log detail |
| `REDIS_URL` | `redis://localhost:6379/0` | Used when running the API without Docker. Compose sets its own value. |
