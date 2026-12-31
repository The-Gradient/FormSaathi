from typing import Any, Literal, Self

from pydantic import BaseModel, Field, model_validator

from app.models.criteria import Criteria, Target
from app.models.file_checks import Check, FileFacts, check_file
from app.models.planner import WorkFile
from app.models.sessions import Session


class SessionCreated(BaseModel):
    session_id: str


class SessionView(BaseModel):
    status: Literal["reading", "ready", "failed"]
    error: str | None
    criteria: Criteria | None

    @classmethod
    def render(cls, session: Session) -> Self:
        return cls(status=session.status, error=session.error, criteria=session.criteria)


class FileInput(BaseModel):
    target: Target
    facts: FileFacts


class RunRequest(BaseModel):
    files: dict[str, FileInput] = Field(min_length=1, max_length=30)

    def work(self) -> dict[str, WorkFile]:
        return {id: WorkFile(target=f.target, facts=f.facts) for id, f in self.files.items()}


class ToolResult(BaseModel):
    call_id: str = Field(max_length=200)
    facts: FileFacts | None = None
    error: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def one_outcome(self) -> Self:
        if (self.facts is None) == (self.error is None):
            raise ValueError("Send either facts or error")
        return self


class ResultsRequest(BaseModel):
    results: list[ToolResult] = Field(min_length=1, max_length=30)


class ToolCallView(BaseModel):
    id: str
    name: str
    file_id: str
    args: dict[str, Any]


class TurnView(BaseModel):
    """Tool calls for the browser to run, or the agent's closing message."""

    status: Literal["tool_calls", "finished"]
    calls: list[ToolCallView]
    message: str | None
    checks: dict[str, list[Check]]

    @classmethod
    def render(cls, session: Session, message: str | None) -> Self:
        run = session.run
        assert run is not None  # noqa: S101 - a turn always follows a started run
        return cls(
            status="tool_calls" if message is None else "finished",
            calls=[ToolCallView(**call.model_dump()) for call in run.pending],
            message=message,
            checks={id: check_file(work.target, work.facts) for id, work in run.files.items()},
        )
