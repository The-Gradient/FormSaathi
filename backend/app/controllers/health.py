from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from redis.asyncio import Redis

from app.models.health import redis_is_up
from app.views.health import Health

router = APIRouter(tags=["health"])


def get_redis(request: Request) -> Redis:
    return request.app.state.redis


@router.get("/health", responses={503: {"model": Health}})
async def health(response: Response, redis: Annotated[Redis, Depends(get_redis)]) -> Health:
    """Reports 503 when Redis is down, because the API cannot do its work without it."""
    redis_up = await redis_is_up(redis)
    if not redis_up:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return Health.render(redis_up=redis_up)
