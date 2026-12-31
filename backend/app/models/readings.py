"""What has been read from each notification, shared by everyone who uploads the same one."""

from typing import Literal

from pydantic import BaseModel
from redis.asyncio import Redis

from app.models.criteria import Criteria

# How long a notification may wait in the queue and be read before we give up on it.
JOB_SECONDS = 900


class Reading(BaseModel):
    status: Literal["reading", "ready", "failed"]
    error: str | None = None
    criteria: Criteria | None = None


class ReadingStore:
    def __init__(self, redis: Redis, retention_days: int) -> None:
        self._redis = redis
        self._ttl = retention_days * 86_400

    async def criteria(self, key: str) -> Criteria | None:
        """Each use restarts the retention period, so a popular notification is not read again."""
        data = await self._redis.getex(f"criteria:{key}", ex=self._ttl)
        return Criteria.model_validate_json(data) if data else None

    async def find(self, document: str) -> Reading:
        # Checked before the result: the worker saves the result first and then clears the job.
        busy = await self._redis.exists(f"job:{document}")
        if criteria := await self.criteria(document):
            return Reading(status="ready", criteria=criteria)
        if busy:
            return Reading(status="reading")
        error = await self._redis.get(f"failure:{document}")
        return Reading(
            status="failed",
            error=error or "Reading this notification took too long. Upload it again.",
        )

    async def claim(self, document: str) -> bool:
        """True for the first upload of a notification. Later ones wait for the same result."""
        return bool(await self._redis.set(f"job:{document}", "1", nx=True, ex=JOB_SECONDS))

    async def release(self, document: str) -> None:
        await self._redis.delete(f"job:{document}")

    async def save(self, key: str, criteria: Criteria) -> None:
        await self._redis.set(f"criteria:{key}", criteria.model_dump_json(), ex=self._ttl)

    async def fail(self, document: str, message: str) -> None:
        """Kept briefly, for those already waiting. The next upload tries again."""
        await self._redis.set(f"failure:{document}", message, ex=JOB_SECONDS)
