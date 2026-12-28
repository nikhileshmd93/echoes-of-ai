"""Which Claude models the chat can use, and how a "thinking level" maps onto each model's API rules.

Prices are $ per million tokens (input / output), ordered cheapest to most expensive. Thinking tokens are billed as
output tokens, so a higher thinking level costs more.
"""

DEFAULT_MODEL = "claude-haiku-5-5"
DEFAULT_LEVEL = "off"
LEVELS = ["off", "low", "medium", "high", "max"]

# `off`: how this model turns thinking off, or None if it can't be turned off (thinking is always on).
MODELS: list[dict] = [
    {"id": "claude-haiku-5-5", "name": "Haiku 5.5", "input": 0.10, "output": 0.50, "cache_read": 0.01, "off": "disabled",
     "blurb": "Fastest and cheapest. Good for quick lookups and simple questions."},
    {"id": "claude-sonnet-5-5", "name": "Sonnet 5.5", "input": 2.00, "output": 10.00, "cache_read": 0.10, "off": "between_tools",
     "blurb": "Balanced everyday choice."},
    {"id": "claude-opus-5-5", "name": "Opus 5.5", "input": 4.00, "output": 20.00, "cache_read": 0.20, "off": None,
     "blurb": "Deeper analysis of your portfolio. Always thinks."},
    {"id": "claude-fable-5-2", "name": "Fable 5.2", "input": 8.00, "output": 40.00, "cache_read": 0.20, "off": None,
     "blurb": "Most capable, slowest and costliest. Always thinks."},
]

_MAX_TOKENS = {"off": 4096, "low": 8000, "medium": 16000, "high": 32000, "max": 48000}


def public_models() -> list[dict]:
    """What the UI needs: ordered cheapest first, with whether thinking can be switched off."""
    return [{**m, "can_turn_off": m["off"] is not None} for m in MODELS]


def build_params(model_id: str | None, level: str | None) -> dict:
    """Request parameters (model, max_tokens, thinking, output_config) that are valid for this model and level."""
    spec = next((m for m in MODELS if m["id"] == model_id), None) or next(m for m in MODELS if m["id"] == DEFAULT_MODEL)
    lvl = level if level in LEVELS else DEFAULT_LEVEL
    if lvl == "off" and spec["off"] is None:
        lvl = "low"                                   # Opus / Fable can't turn thinking off: the lowest level is the floor

    params: dict = {"model": spec["id"], "max_tokens": _MAX_TOKENS[lvl]}
    if lvl == "off":
        # Haiku: explicitly disabled. Sonnet 5.5 rejects "disabled" and uses "between_tools" instead (no other fields).
        params["thinking"] = {"type": spec["off"]}
    else:
        params["thinking"] = {"type": "adaptive"}
        params["output_config"] = {"effort": lvl}
    return params


WEB_SEARCH_COST_USD = 0.01   # per search


def estimate_cost(model_id: str, input_tokens: int = 0, output_tokens: int = 0, cache_read: int = 0, cache_write: int = 0, searches: int = 0) -> float:
    """Estimated $ for one reply. Cache writes cost 1.25x input; the Haiku cache-read price is an assumption (10% of input)."""
    m = next((x for x in MODELS if x["id"] == model_id), None)
    if not m:
        return 0.0
    return round((input_tokens * m["input"] + cache_read * m["cache_read"] + cache_write * m["input"] * 1.25 + output_tokens * m["output"]) / 1e6
                 + searches * WEB_SEARCH_COST_USD, 6)
