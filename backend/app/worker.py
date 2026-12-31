"""Background worker. Run with: python -m app.worker"""

import asyncio
import logging

from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.config import get_settings
from app.models.llm import create_provider
from app.models.notification_jobs import NotificationReader

logger = logging.getLogger(__name__)


async def main() -> None:
    settings = get_settings()
    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s %(message)s"
    )
    llm = create_provider(settings)
    if llm is None:
        logger.warning("LLM_API_KEY is not set, so the worker has nothing to do")
        await asyncio.Event().wait()
        return
    redis = Redis.from_url(settings.redis_url, socket_connect_timeout=5, decode_responses=True)
    reader = NotificationReader(redis, settings, llm)
    logger.info("Worker ready")
    while True:
        try:
            await reader.run_next()
        except (RedisError, OSError) as error:
            logger.warning("Redis unavailable: %s", type(error).__name__)
            await asyncio.sleep(3)


if __name__ == "__main__":
    asyncio.run(main())
