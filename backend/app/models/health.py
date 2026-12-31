import logging

from redis.asyncio import Redis
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)


async def redis_is_up(redis: Redis) -> bool:
    try:
        await redis.ping()
    except (RedisError, OSError) as error:
        logger.warning("Redis health check failed: %s", type(error).__name__)
        return False
    return True
