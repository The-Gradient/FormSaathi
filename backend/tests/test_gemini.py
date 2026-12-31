"""The Gemini adapter, against a stand-in for the network."""

import asyncio
import json
import logging
from typing import Any

import httpx2
import pytest
from google.genai import types

from app.config import Settings
from app.models.agent import TOOL_SPECS
from app.models.criteria import Extraction
from app.models.errors import UserError
from app.models.llm import AnthropicProvider, GeminiProvider, create_provider
from tests.fakes import EXTRACTION

USAGE = {"total_input_tokens": 100, "total_output_tokens": 5, "total_thought_tokens": 20}
CALL = {"type": "function_call", "id": "c1", "name": "trim_margins", "arguments": {"file_id": "f"}}
USER = {"role": "user", "text": "x"}


def provider(
    reply: dict[str, Any] | int, seen: list[httpx2.Request], wait: str = "0.01"
) -> GeminiProvider:
    def answer(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        if isinstance(reply, int):
            error = {"message": "SECRET TEXT", "code": "x"}
            return httpx2.Response(reply, headers={"retry-after": wait}, json={"error": error})
        return httpx2.Response(200, json={"id": "i", "usage": USAGE} | reply)

    network = httpx2.AsyncClient(transport=httpx2.MockTransport(answer))
    settings = Settings(_env_file=None, llm_api_key="test-key", llm_read_timeout_seconds=2)
    # The real client, including its retry settings, with only the network replaced.
    build = types.HttpOptions
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(types, "HttpOptions", lambda **o: build(**o, httpx_async_client=network))
        return GeminiProvider(settings)


def output(text: str) -> dict[str, Any]:
    return {"type": "model_output", "content": [{"type": "text", "text": text}]}


def test_provider_follows_the_settings() -> None:
    def made(**changes: str) -> object:
        return create_provider(Settings(_env_file=None, **changes))

    assert made(llm_api_key="") is None
    assert isinstance(made(llm_api_key="k"), GeminiProvider)
    assert isinstance(made(llm_api_key="k", llm_provider="anthropic"), AnthropicProvider)


def test_extracts_without_storing_and_counts_thinking() -> None:
    seen: list[httpx2.Request] = []
    steps = [{"type": "thought", "signature": "abc"}, output(EXTRACTION.model_dump_json())]
    llm = provider({"status": "completed", "steps": steps}, seen)
    result, usage = asyncio.run(llm.extract("s", "p", Extraction))
    assert result == EXTRACTION
    assert (usage.input_tokens, usage.output_tokens) == (100, 25)
    body = json.loads(seen[0].content)
    assert body["store"] is False
    assert body["response_format"]["mime_type"] == "application/json"
    assert "test-key" not in str(seen[0].url)


@pytest.mark.parametrize(
    "reply",
    [
        {"status": "incomplete", "steps": [output('{"title"')]},
        {"status": "failed", "steps": []},
        {"status": "completed", "steps": [output("not json")]},
    ],
)
def test_unusable_extraction_is_discarded(reply: dict[str, Any]) -> None:
    result, usage = asyncio.run(provider(reply, []).extract("s", "p", Extraction))
    assert result is None
    assert usage.output_tokens == 25


def test_cut_off_turn_runs_no_tools() -> None:
    llm = provider({"status": "incomplete", "steps": [CALL]}, [])
    with pytest.raises(UserError):
        asyncio.run(llm.next_turn("s", [USER], TOOL_SPECS))


def test_replays_the_conversation_unchanged() -> None:
    seen: list[httpx2.Request] = []
    steps = [{"type": "thought", "signature": "abc"}, CALL]
    llm = provider({"status": "requires_action", "steps": steps}, seen)
    reply = asyncio.run(llm.next_turn("s", [USER], TOOL_SPECS))
    assert [(c.id, c.name, c.args) for c in reply.calls] == [
        ("c1", "trim_margins", {"file_id": "f"})
    ]
    results = [{"id": "c1", "content": "failed", "is_error": True}]
    history = [USER, {"role": "assistant", "raw": reply.raw}, {"role": "tools", "results": results}]
    asyncio.run(llm.next_turn("s", history, TOOL_SPECS))
    sent = json.loads(seen[1].content)["input"]
    assert sent[1:3] == steps
    # Gemini answers 400 when the name is missing.
    assert sent[3]["name"] == "trim_margins"
    assert (sent[3]["call_id"], sent[3]["is_error"]) == ("c1", True)


@pytest.mark.parametrize(
    ("status", "message"),
    [(401, "not set up"), (403, "not set up"), (400, "busy"), (429, "limit"), (500, "busy")],
)
def test_errors_are_plain_and_keep_content_out_of_logs(
    status: int, message: str, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)
    with pytest.raises(UserError, match=message):
        asyncio.run(provider(status, []).extract("s", "p", Extraction))
    assert "SECRET TEXT" not in caplog.text


@pytest.mark.parametrize(("status", "tries", "message"), [(429, 1, "limit"), (503, 2, "busy")])
def test_only_short_outages_are_retried(status: int, tries: int, message: str) -> None:
    seen: list[httpx2.Request] = []
    with pytest.raises(UserError, match=message):
        asyncio.run(provider(status, seen).extract("s", "p", Extraction))
    assert len(seen) == tries


@pytest.mark.parametrize("status", [429, 503])
def test_never_waits_as_long_as_the_provider_asks(status: int) -> None:
    async def read() -> None:
        # Google asks for 17 hours once a daily limit is reached. That must not freeze the worker.
        async with asyncio.timeout(5):
            await provider(status, [], wait="61616").extract("s", "p", Extraction)

    with pytest.raises(UserError):
        asyncio.run(read())
