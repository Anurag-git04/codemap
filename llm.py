"""Unified LLM client for CodeMap.

Works with Google Gemini's OpenAI-compatible endpoint by default, or any
OpenAI-compatible API (OpenAI, Groq, Ollama, OpenRouter, etc.) via
LLM_BASE_URL, LLM_MODEL, and GEMINI_API_KEY / LLM_API_KEY.
"""

from __future__ import annotations

import os
from typing import Any

from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()

DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"
DEFAULT_MODEL = "gemini-2.5-flash"

_runtime_config: dict[str, str | None] = {
    "api_key": None,
    "base_url": None,
    "model": None,
}
_client: OpenAI | None = None
_client_signature: tuple[str, str] | None = None


def get_config() -> dict[str, Any]:
    """Return effective LLM configuration without exposing the raw API key."""
    api_key = (
        _runtime_config["api_key"]
        or os.getenv("GEMINI_API_KEY")
        or os.getenv("LLM_API_KEY")
        or ""
    )
    base_url = _runtime_config["base_url"] or os.getenv("LLM_BASE_URL") or DEFAULT_BASE_URL
    model = _runtime_config["model"] or os.getenv("LLM_MODEL") or DEFAULT_MODEL
    return {
        "configured": bool(api_key.strip()),
        "base_url": base_url,
        "model": model,
        "key_hint": f"...{api_key[-4:]}" if len(api_key) >= 4 else "",
    }


def configure(
    api_key: str | None = None,
    base_url: str | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    """Update runtime LLM settings (used by the web UI settings drawer)."""
    global _client, _client_signature
    if api_key is not None:
        _runtime_config["api_key"] = api_key.strip() or None
    if base_url is not None:
        _runtime_config["base_url"] = base_url.strip() or None
    if model is not None:
        _runtime_config["model"] = model.strip() or None
    _client = None
    _client_signature = None
    return get_config()


def is_configured() -> bool:
    """Return True when an API key is available."""
    return bool(get_config()["configured"])


def client() -> OpenAI:
    """Return a cached OpenAI client configured for the active provider."""
    global _client, _client_signature
    api_key = (
        _runtime_config["api_key"]
        or os.getenv("GEMINI_API_KEY")
        or os.getenv("LLM_API_KEY")
        or ""
    ).strip()
    base_url = (
        _runtime_config["base_url"] or os.getenv("LLM_BASE_URL") or DEFAULT_BASE_URL
    ).strip()

    if not api_key:
        raise RuntimeError(
            "No API key found. Set GEMINI_API_KEY (or LLM_API_KEY) in your environment "
            "or enter one in the UI Settings panel. Get a free key at "
            "https://aistudio.google.com/api-keys"
        )

    sig = (api_key, base_url)
    if _client is None or _client_signature != sig:
        _client = OpenAI(api_key=api_key, base_url=base_url)
        _client_signature = sig
    return _client


def chat(
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
    model: str | None = None,
) -> Any:
    """Send chat messages and return the assistant message object."""
    active_model = model or get_config()["model"]
    kwargs: dict[str, Any] = {"model": active_model, "messages": messages}
    if tools:
        kwargs["tools"] = tools
    response = client().chat.completions.create(**kwargs)
    return response.choices[0].message


def ask(
    prompt: str,
    system: str = "You are a helpful assistant.",
    model: str | None = None,
) -> str:
    """Send a single system+user prompt and return the text reply."""
    msg = chat(
        [
            {"role": "system", "content": system},
            {"role": "user", "content": prompt},
        ],
        model=model,
    )
    return msg.content or ""
