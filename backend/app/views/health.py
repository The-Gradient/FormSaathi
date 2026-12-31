from typing import Literal, Self

from pydantic import BaseModel


class Health(BaseModel):
    status: Literal["ok", "unavailable"]
    redis: Literal["ok", "unavailable"]

    @classmethod
    def render(cls, *, redis_up: bool) -> Self:
        state = "ok" if redis_up else "unavailable"
        return cls(status=state, redis=state)
