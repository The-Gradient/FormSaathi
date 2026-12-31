"""One interface for every AI provider, so other code never depends on a particular one."""

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any, Protocol

import anthropic
from google import genai
from google.genai import _interactions as gemini_errors
from google.genai import types as gemini_types
from pydantic import BaseModel, ValidationError

from app.config import Settings
from app.models.errors import UserError

logger = logging.getLogger(__name__)

LIMIT = "The AI service has reached its limit for now. Try again later."
BUSY = "The AI service is busy or unavailable. Try again in a few minutes."


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0


@dataclass
class ToolSpec:
    name: str
    description: str
    args: type[BaseModel]


@dataclass
class ToolCall:
    id: str
    name: str
    args: Any


@dataclass
class AgentReply:
    text: str
    calls: list[ToolCall]
    # What the provider needs to see again next time. Stored, never inspected.
    raw: list[dict[str, Any]]
    usage: Usage = field(default_factory=Usage)


class LLMProvider(Protocol):
    async def extract[T: BaseModel](
        self, system: str, prompt: str, schema: type[T]
    ) -> tuple[T | None, Usage]:
        """Fills in the schema, or returns None when the output did not match it."""
        ...

    async def next_turn(
        self, system: str, history: list[dict[str, Any]], tools: list[ToolSpec]
    ) -> AgentReply:
        """Continues a conversation.

        History items are {"role": "user", "text"}, {"role": "assistant", "raw"} and
        {"role": "tools", "results": [{"id", "content", "is_error"}]}.
        """
        ...


class AnthropicProvider:
    def __init__(self, settings: Settings) -> None:
        self._client = anthropic.AsyncAnthropic(
            api_key=settings.llm_api_key.get_secret_value(),
            timeout=settings.llm_timeout_seconds,
            max_retries=1,
        )
        self._read_timeout = settings.llm_read_timeout_seconds
        self._model = settings.llm_model
        self._max_tokens = settings.llm_max_tokens

    async def _send(self, **request: Any) -> Any:
        try:
            response = await self._client.beta.messages.create(
                model=self._model,
                max_tokens=self._max_tokens,
                # If a safety filter wrongly declines a notification, another model answers instead.
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                **request,
            )
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as error:
            logger.error("AI provider rejected our credentials (%s)", error.status_code)
            raise UserError("The AI service is not set up correctly.", 503) from None
        except anthropic.RateLimitError:
            logger.warning("AI provider rate limit reached")
            raise UserError(BUSY, 503) from None
        except anthropic.APIStatusError as error:
            logger.error("AI provider error %s, request %s", error.status_code, error.request_id)
            raise UserError(BUSY, 503) from None
        except anthropic.APIConnectionError as error:
            logger.warning("AI provider unreachable: %s", type(error).__name__)
            raise UserError(BUSY, 503) from None
        return response

    @staticmethod
    def _usage(response: Any) -> Usage:
        u = response.usage
        # Cached tokens are counted at full price, so the daily cap can only be too careful.
        cached = (u.cache_creation_input_tokens or 0) + (u.cache_read_input_tokens or 0)
        return Usage(u.input_tokens + cached, u.output_tokens)

    async def extract[T: BaseModel](
        self, system: str, prompt: str, schema: type[T]
    ) -> tuple[T | None, Usage]:
        response = await self._send(
            timeout=self._read_timeout,
            system=system,
            messages=[{"role": "user", "content": prompt}],
            output_config={
                "effort": "medium",
                "format": {"type": "json_schema", "schema": anthropic.transform_schema(schema)},
            },
        )
        usage = self._usage(response)
        texts = [block.text for block in response.content if block.type == "text"]
        if response.stop_reason != "end_turn" or not texts:
            logger.warning("Extraction stopped early: %s", response.stop_reason)
            return None, usage
        try:
            return schema.model_validate_json(texts[-1]), usage
        except ValidationError as error:
            logger.warning("Extraction did not match the schema: %d errors", error.error_count())
            return None, usage

    async def next_turn(
        self, system: str, history: list[dict[str, Any]], tools: list[ToolSpec]
    ) -> AgentReply:
        response = await self._send(
            system=system,
            messages=[self._message(item) for item in history],
            tools=[
                {
                    "name": tool.name,
                    "description": tool.description,
                    "strict": True,
                    "input_schema": anthropic.transform_schema(tool.args),
                }
                for tool in tools
            ],
            cache_control={"type": "ephemeral"},
            output_config={"effort": "low"},
        )
        if response.stop_reason not in ("end_turn", "tool_use"):
            logger.warning("Agent turn stopped early: %s", response.stop_reason)
            raise UserError("The AI could not finish this step. Try again.", 502)
        calls = [
            ToolCall(block.id, block.name, block.input)
            for block in response.content
            if block.type == "tool_use"
        ]
        text = "\n".join(block.text for block in response.content if block.type == "text")
        raw = [block.to_dict() for block in response.content]
        return AgentReply(text.strip(), calls, raw, self._usage(response))

    @staticmethod
    def _message(item: dict[str, Any]) -> dict[str, Any]:
        if item["role"] == "assistant":
            return {"role": "assistant", "content": item["raw"]}
        if item["role"] == "tools":
            return {
                "role": "user",
                "content": [
                    {
                        "type": "tool_result",
                        "tool_use_id": result["id"],
                        "content": result["content"],
                        "is_error": result["is_error"],
                    }
                    for result in item["results"]
                ],
            }
        return {"role": "user", "content": item["text"]}


class GeminiProvider:
    """Google's Interactions API, with nothing stored at Google between requests."""

    def __init__(self, settings: Settings) -> None:
        self._client = genai.Client(
            api_key=settings.llm_api_key.get_secret_value(),
            http_options=gemini_types.HttpOptions(
                # Not 429: the client would wait as long as Google asks, which is hours once a daily
                # limit is reached.
                retry_options=gemini_types.HttpRetryOptions(
                    attempts=2, http_status_codes=[500, 502, 503, 504]
                )
            ),
        )
        self._timeout = settings.llm_timeout_seconds
        self._read_timeout = settings.llm_read_timeout_seconds
        self._model = settings.llm_model
        self._max_tokens = settings.llm_max_tokens

    async def _send(self, thinking: str, timeout: float, **request: Any) -> Any:
        try:
            # A hard stop, because the client's own timeout leaves out its waits between tries.
            async with asyncio.timeout(timeout):
                return await self._client.aio.interactions.create(
                    model=self._model,
                    store=False,
                    timeout=timeout,
                    generation_config={
                        "thinking_level": thinking,
                        "max_output_tokens": self._max_tokens,
                    },
                    **request,
                )
        except TimeoutError:
            logger.warning("AI provider took longer than %d seconds", timeout)
            raise UserError(BUSY, 503) from None
        except gemini_errors.APIStatusError as error:
            # The message is not logged, because it can repeat parts of the request.
            if error.status_code in (401, 403):
                logger.error("AI provider rejected our credentials (%s)", error.status_code)
                raise UserError("The AI service is not set up correctly.", 503) from None
            if error.status_code == 429:
                logger.error("AI provider limit reached. Check the key's plan and rate limits.")
                raise UserError(LIMIT, 503) from None
            logger.error("AI provider error %s", error.status_code)
            raise UserError(BUSY, 503) from None
        except gemini_errors.APIError as error:
            logger.warning("AI provider unreachable: %s", type(error).__name__)
            raise UserError(BUSY, 503) from None

    @staticmethod
    def _usage(response: Any) -> Usage:
        u = response.usage
        if u is None:
            return Usage()
        # Thinking is billed as output. Cached tokens are already part of the input count.
        return Usage(
            (u.total_input_tokens or 0) + (u.total_tool_use_tokens or 0),
            (u.total_output_tokens or 0) + (u.total_thought_tokens or 0),
        )

    async def extract[T: BaseModel](
        self, system: str, prompt: str, schema: type[T]
    ) -> tuple[T | None, Usage]:
        response = await self._send(
            "medium",
            self._read_timeout,
            system_instruction=system,
            input=prompt,
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": schema.model_json_schema(),
            },
        )
        usage = self._usage(response)
        if response.status != "completed" or not response.output_text:
            logger.warning("Extraction stopped early: %s", response.status)
            return None, usage
        try:
            return schema.model_validate_json(response.output_text), usage
        except ValidationError as error:
            logger.warning("Extraction did not match the schema: %d errors", error.error_count())
            return None, usage

    async def next_turn(
        self, system: str, history: list[dict[str, Any]], tools: list[ToolSpec]
    ) -> AgentReply:
        response = await self._send(
            "low",
            self._timeout,
            system_instruction=system,
            input=self._steps(history),
            tools=[
                {
                    "type": "function",
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": tool.args.model_json_schema(),
                }
                for tool in tools
            ],
        )
        if response.status not in ("completed", "requires_action"):
            logger.warning("Agent turn stopped early: %s", response.status)
            raise UserError("The AI could not finish this step. Try again.", 502)
        steps = response.steps or []
        calls = [
            ToolCall(step.id, step.name, step.arguments)
            for step in steps
            if step.type == "function_call"
        ]
        # Includes the signed thinking steps, which Gemini needs back unchanged.
        raw = [step.model_dump(mode="json", exclude_none=True) for step in steps]
        return AgentReply((response.output_text or "").strip(), calls, raw, self._usage(response))

    @staticmethod
    def _steps(history: list[dict[str, Any]]) -> list[dict[str, Any]]:
        steps: list[dict[str, Any]] = []
        names: dict[str, str] = {}
        for item in history:
            if item["role"] == "assistant":
                steps += item["raw"]
                names |= {s["id"]: s["name"] for s in item["raw"] if s["type"] == "function_call"}
            elif item["role"] == "tools":
                steps += [
                    {
                        "type": "function_result",
                        "call_id": result["id"],
                        # The SDK calls this optional, but the API rejects results without it.
                        "name": names[result["id"]],
                        "result": [{"type": "text", "text": result["content"]}],
                        "is_error": result["is_error"],
                    }
                    for result in item["results"]
                ]
            else:
                content = [{"type": "text", "text": item["text"]}]
                steps.append({"type": "user_input", "content": content})
        return steps


PROVIDERS = {"anthropic": AnthropicProvider, "gemini": GeminiProvider}


def create_provider(settings: Settings) -> LLMProvider | None:
    """Returns None when no key is set. The file tools and health check work without one."""
    if not settings.llm_api_key.get_secret_value():
        return None
    return PROVIDERS[settings.llm_provider](settings)
