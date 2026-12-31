from typing import Annotated

from fastapi import Depends, Request
from redis.asyncio import Redis

from app.config import Settings
from app.models.errors import UserError
from app.models.llm import LLMProvider


def get_redis(request: Request) -> Redis:
    return request.app.state.redis


def get_app_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_llm(request: Request) -> LLMProvider:
    if request.app.state.llm is None:
        raise UserError("The Form Agent is not switched on for this site yet.", 503)
    return request.app.state.llm


def get_client_ip(request: Request) -> str:
    if request.app.state.settings.trust_proxy and (ip := request.headers.get("x-real-ip")):
        return ip
    return request.client.host if request.client else "unknown"


RedisDep = Annotated[Redis, Depends(get_redis)]
SettingsDep = Annotated[Settings, Depends(get_app_settings)]
LLMDep = Annotated[LLMProvider, Depends(get_llm)]
ClientIp = Annotated[str, Depends(get_client_ip)]
