"""Agent sessions, kept in Redis. The random id is the only way to reach one."""

import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, Literal

from pydantic import BaseModel, Field
from redis.asyncio import Redis

from app.models.criteria import Criteria
from app.models.errors import UserError
from app.models.planner import WorkFile
from app.models.readings import ReadingStore

LOCK_SECONDS = 240


class PendingCall(BaseModel):
    id: str
    name: str
    file_id: str
    args: dict[str, Any]


class Run(BaseModel):
    files: dict[str, WorkFile]
    # Both stay empty unless the AI is needed.
    ai_files: list[str] = Field(default_factory=list)
    history: list[dict[str, Any]] = Field(default_factory=list)
    pending: list[PendingCall] = Field(default_factory=list)
    # Results the API already knows, held until the browser returns the rest.
    held_results: list[dict[str, Any]] = Field(default_factory=list)
    turns: int = 0


class Session(BaseModel):
    id: str = Field(default_factory=lambda: secrets.token_urlsafe(24))
    # Which notification this is about. Everyone who uploads the same PDF shares one reading of it.
    document: str
    status: Literal["reading", "ready", "failed"] = "reading"
    error: str | None = None
    criteria: Criteria | None = None
    run: Run | None = None


class SessionStore:
    def __init__(self, redis: Redis, retention_days: int) -> None:
        self._redis = redis
        self._ttl = retention_days * 86_400
        self._readings = ReadingStore(redis, retention_days)

    async def save(self, session: Session) -> None:
        # What was read is stored once for each notification, not again for each visitor.
        data = session.model_dump_json(exclude={"status", "error", "criteria"})
        await self._redis.set(f"session:{session.id}", data, ex=self._ttl)

    async def load(self, session_id: str) -> Session:
        data = await self._redis.get(f"session:{session_id}")
        if data is None:
            raise UserError("This session has expired. Upload the notification again.", 404)
        session = Session.model_validate_json(data)
        reading = await self._readings.find(session.document)
        session.status, session.error = reading.status, reading.error
        session.criteria = reading.criteria
        return session

    @asynccontextmanager
    async def locked(self, session_id: str) -> AsyncIterator[Session]:
        """Lets one request at a time move a session forward."""
        key = f"session-lock:{session_id}"
        token = secrets.token_hex(8)
        if not await self._redis.set(key, token, nx=True, ex=LOCK_SECONDS):
            raise UserError("The agent is still working on your last request.", 409)
        try:
            yield await self.load(session_id)
        finally:
            if await self._redis.get(key) == token:
                await self._redis.delete(key)
