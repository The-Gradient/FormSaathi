"""Runs the API and its worker together with an in-memory Redis, for development without Docker.

Run with: uv run python dev.py. Everything it stores is lost when it stops.
"""

import asyncio
import logging
import os

import uvicorn
from fakeredis import FakeAsyncRedis

from app.config import Settings, get_settings
from app.main import create_app
from app.models.llm import LLMProvider, create_provider
from app.models.notification_jobs import NotificationReader


async def serve(settings: Settings, llm: LLMProvider | None, port: int, log_level: str) -> None:
    app = create_app(settings, llm)
    server = uvicorn.Server(uvicorn.Config(app, port=port, log_level=log_level))
    serving = asyncio.create_task(server.serve())
    while not server.started and not serving.done():
        await asyncio.sleep(0.05)
    redis = app.state.redis = FakeAsyncRedis(decode_responses=True)
    reader = NotificationReader(redis, settings, llm) if llm else None
    while reader and not serving.done():
        await reader.run_next(wait_seconds=1)
    await serving


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    current = get_settings()
    port = int(os.environ.get("PORT", "8000"))
    asyncio.run(serve(current, create_provider(current), port, "info"))
