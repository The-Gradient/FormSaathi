"""Daily limits for each visitor and a spending cap for the whole site."""

import hashlib
import logging
from datetime import UTC, datetime

from redis.asyncio import Redis

from app.config import Settings
from app.models.errors import UserError
from app.models.llm import Usage

logger = logging.getLogger(__name__)
TWO_DAYS = 172_800


def _today() -> str:
    return datetime.now(UTC).date().isoformat()


async def use_daily_quota(redis: Redis, name: str, ip: str, limit: int, message: str) -> None:
    visitor = hashlib.sha256(ip.encode()).hexdigest()[:24]
    key = f"quota:{name}:{_today()}:{visitor}"
    async with redis.pipeline() as pipe:
        used, _ = await pipe.incr(key).expire(key, TWO_DAYS).execute()
    if used > limit:
        raise UserError(message, 429)


async def ensure_budget(redis: Redis, settings: Settings) -> None:
    spent = float(await redis.get(f"spend:{_today()}") or 0)
    if spent >= settings.daily_spend_cap_usd:
        raise UserError(
            "FormSaathi's AI has reached its limit for today. It starts again tomorrow. "
            "The file tools still work.",
            503,
        )


async def record_usage(redis: Redis, settings: Settings, usage: Usage, task: str) -> None:
    cost = (
        usage.input_tokens * settings.llm_input_price
        + usage.output_tokens * settings.llm_output_price
    ) / 1_000_000
    key = f"spend:{_today()}"
    async with redis.pipeline() as pipe:
        await pipe.incrbyfloat(key, cost).expire(key, TWO_DAYS).execute()
    logger.info(
        "AI use: task=%s input_tokens=%d output_tokens=%d cost_usd=%.4f",
        task,
        usage.input_tokens,
        usage.output_tokens,
        cost,
    )
