"""Model provider layer. Gemini (google-genai) by default; an OpenAI-compatible adapter keeps NIM/vLLM possible.

All calls go through a global token bucket (free-tier RPM limits) and retry with backoff.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from typing import Any, Protocol, TypeVar

from pydantic import BaseModel

from .config import get_settings

log = logging.getLogger("scholargraph.llm")
T = TypeVar("T", bound=BaseModel)


class RateLimiter:
    def __init__(self, rpm: int):
        self.interval = 60.0 / max(rpm, 1)
        self.lock = threading.Lock()
        self.next_at = 0.0

    def wait(self) -> None:
        with self.lock:
            t = time.monotonic()
            delay = max(0.0, self.next_at - t)
            self.next_at = max(t, self.next_at) + self.interval
        if delay:
            time.sleep(delay)


class Usage:
    def __init__(self) -> None:
        self.input_tokens = 0
        self.output_tokens = 0
        self.calls = 0

    def add(self, i: int, o: int) -> None:
        self.input_tokens += i or 0
        self.output_tokens += o or 0
        self.calls += 1


class Provider(Protocol):
    def generate(self, prompt: str, *, system: str = "", model: str | None = None, schema: type[T] | None = None,
                 temperature: float = 0.2, usage: Usage | None = None) -> Any: ...

    def embed(self, texts: list[str], *, task: str = "RETRIEVAL_DOCUMENT") -> list[list[float]]: ...


def _retry_delay(err: Exception, attempt: int) -> float:
    m = re.search(r"retry in ([\d.]+)s|retryDelay['\"]?: ?['\"]?(\d+)", str(err))
    if m:
        return min(float(m.group(1) or m.group(2)) + 1, 90)
    return min(2 ** attempt * 2, 60)


def _transient(err: Exception) -> bool:
    s = str(err)
    return any(k in s for k in ("429", "RESOURCE_EXHAUSTED", "500", "503", "UNAVAILABLE", "overloaded", "timed out",
                                "deadline", "DEADLINE", "INTERNAL"))


class GeminiProvider:
    def __init__(self) -> None:
        from google import genai

        s = get_settings()
        if not s.gemini_api_key:
            raise ValueError("GEMINI_API_KEY is not configured on the server")
        self.client = genai.Client(api_key=s.gemini_api_key)
        self.s = s
        self.limiter = RateLimiter(s.sg_llm_rpm)
        self.embed_limiter = RateLimiter(s.sg_embed_rpm)

    def generate(self, prompt, *, system="", model=None, schema=None, temperature=0.2, usage=None):
        from google.genai import types

        cfg: dict[str, Any] = {"temperature": temperature}
        if system:
            cfg["system_instruction"] = system
        if schema is not None:
            cfg["response_mime_type"] = "application/json"
            cfg["response_schema"] = schema
        model = model or self.s.sg_model_lead
        last: Exception | None = None
        for attempt in range(6):
            self.limiter.wait()
            try:
                resp = self.client.models.generate_content(
                    model=model, contents=prompt, config=types.GenerateContentConfig(**cfg)
                )
                um = getattr(resp, "usage_metadata", None)
                if usage is not None and um is not None:
                    usage.add(um.prompt_token_count or 0, um.candidates_token_count or 0)
                if schema is None:
                    return resp.text or ""
                parsed = getattr(resp, "parsed", None)
                if isinstance(parsed, schema):
                    return parsed
                return schema.model_validate(json.loads(_strip_fences(resp.text or "{}")))
            except Exception as e:  # noqa: BLE001
                last = e
                if not _transient(e) and "validation" not in str(e).lower() and "JSON" not in str(e):
                    raise
                d = _retry_delay(e, attempt)
                log.warning("LLM call failed (attempt %s): %s; retrying in %.1fs", attempt + 1, str(e)[:200], d)
                time.sleep(d)
        raise RuntimeError(f"LLM call failed after retries: {last}")

    def embed(self, texts, *, task="RETRIEVAL_DOCUMENT"):
        from google.genai import types

        out: list[list[float]] = []
        for i in range(0, len(texts), 90):
            batch = [t[:8000] for t in texts[i:i + 90]]
            for attempt in range(6):
                self.embed_limiter.wait()
                try:
                    resp = self.client.models.embed_content(
                        model=self.s.sg_embed_model,
                        contents=batch,
                        config=types.EmbedContentConfig(output_dimensionality=self.s.sg_embed_dim, task_type=task),
                    )
                    out.extend([_normalize(e.values) for e in resp.embeddings])
                    break
                except Exception as e:  # noqa: BLE001
                    if attempt == 5 or not _transient(e):
                        raise
                    time.sleep(_retry_delay(e, attempt))
        return out


def _normalize(v: list[float]) -> list[float]:
    n = sum(x * x for x in v) ** 0.5 or 1.0
    return [x / n for x in v]


def _strip_fences(s: str) -> str:
    s = s.strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*|\s*```$", "", s)
    return s


_provider: Provider | None = None


def get_provider() -> Provider:
    global _provider
    if _provider is None:
        _provider = GeminiProvider()
    return _provider


def set_provider(p: Provider | None) -> None:
    """Test hook / alternative providers."""
    global _provider
    _provider = p
