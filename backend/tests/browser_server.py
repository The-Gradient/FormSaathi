"""The real API and worker with an in-memory Redis and a scripted AI, for the browser tests."""

import asyncio
import os

from app.config import Settings
from dev import serve
from tests.fakes import FakeLLM

if __name__ == "__main__":
    settings = Settings(_env_file=None, pdfs_per_day=10_000, agent_runs_per_day=10_000)
    asyncio.run(serve(settings, FakeLLM(), int(os.environ.get("PORT", "8099")), "warning"))
