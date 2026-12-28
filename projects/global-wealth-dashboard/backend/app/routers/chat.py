import os
from datetime import datetime, timezone

import anthropic
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import ChatUsage
from app.services.fx import get_usd_to_inr
from app.services.india_networth import calculate_india_networth
from app.services.networth import calculate_us_networth
from app.services.anthropic_usage import org_costs, parse_console_csv
from app.services.assistant import CALC_TOOLS, CALC_TOOL_NAMES, CREDIT_TOOL, build_context, build_tail, briefing, clean_targets, credit_info, run_calc_tool
from app.services.chat_models import DEFAULT_LEVEL, DEFAULT_MODEL, build_params, estimate_cost, public_models
from app.services.chat_tools import ACTION_TOOL, TOOLS, build_action, build_proposal

router = APIRouter(prefix="/chat", tags=["chat"])


class Attachment(BaseModel):
    name: str
    media_type: str
    data: str  # base64


class ChatMessage(BaseModel):
    role: str   # "user" | "assistant"
    content: str
    attachments: list[Attachment] = []


class ChatRequest(BaseModel):
    message: str
    history: list[ChatMessage] = []
    attachments: list[Attachment] = []
    model: str | None = None        # one of chat_models.MODELS; defaults to Haiku 5.5
    thinking: str | None = None     # off | low | medium | high | max
    targets: dict[str, float] | None = None   # the user's rebalancing targets (kept in the browser)
    notes: str | None = None        # things the user asked the assistant to remember
    redact: bool = False            # hide names of accounts, assets, loans and goals from the model
    web_search: bool = False        # allow public web search (billed per search)
    credit: dict | None = None      # {usd, at}: the API credit balance the user last entered


_IMAGE_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp"}
_TEXT_TYPES = {"text/plain", "text/csv", "text/markdown", "application/json", "text/tab-separated-values"}
_MAX_TEXT_CHARS = 60_000
_XLSX_TYPES = {
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel.sheet.macroenabled.12",
}


def _xlsx_to_text(raw: bytes) -> str:
    """Render each worksheet as tab-separated text (values, not formulas), capped in size."""
    import io

    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
    parts: list[str] = []
    used = 0
    for ws in wb.worksheets:
        lines = [f"## Sheet: {ws.title}"]
        for row in ws.iter_rows(values_only=True):
            if row is None or all(c is None for c in row):
                continue
            line = "\t".join("" if c is None else str(c) for c in row).rstrip("\t")
            lines.append(line)
            used += len(line) + 1
            if used > _MAX_TEXT_CHARS:
                lines.append("…[truncated]")
                break
        parts.append("\n".join(lines))
        if used > _MAX_TEXT_CHARS:
            break
    return "\n\n".join(parts)


def _content_blocks(text: str, attachments: list[Attachment]):
    """Turn a message + attachments into Anthropic content blocks (or a plain string)."""
    if not attachments:
        return text
    import base64

    blocks: list[dict] = []
    for a in attachments:
        mt = a.media_type.lower()
        if mt in _IMAGE_TYPES:
            blocks.append({"type": "image", "source": {"type": "base64", "media_type": mt, "data": a.data}})
        elif mt == "application/pdf":
            blocks.append({"type": "document", "title": a.name, "source": {"type": "base64", "media_type": mt, "data": a.data}})
        elif mt in _XLSX_TYPES or a.name.lower().endswith((".xlsx", ".xlsm")):
            try:
                body = _xlsx_to_text(base64.b64decode(a.data))
            except Exception as e:
                body = f"(could not read spreadsheet: {e})"
            blocks.append({"type": "text", "text": f"[Attached spreadsheet: {a.name}]\n{body}"})
        elif mt in _TEXT_TYPES or mt.startswith("text/"):
            try:
                body = base64.b64decode(a.data).decode("utf-8", errors="replace")
            except Exception:
                body = ""
            if len(body) > _MAX_TEXT_CHARS:
                body = body[:_MAX_TEXT_CHARS] + "\n…[truncated]"
            blocks.append({"type": "text", "text": f"[Attached file: {a.name}]\n{body}"})
        else:
            blocks.append({"type": "text", "text": f"[Attached file {a.name} ({a.media_type}) could not be read — unsupported type]"})
    blocks.append({"type": "text", "text": text})
    return blocks


def _open_stream(client: anthropic.Anthropic, params: dict, **kwargs):
    """Stream a reply. Sonnet/Opus/Fable also get the server-side refusal fallback (Haiku has none)."""
    if params["model"] != "claude-haiku-5-5":
        return client.beta.messages.stream(betas=["server-side-fallback-2026-07-01"], fallbacks="default", **params, **kwargs)
    return client.messages.stream(**params, **kwargs)


@router.get("/models")
def chat_models():
    """Models the chat can use (cheapest first), their prices, and the defaults."""
    return {"models": public_models(), "default_model": DEFAULT_MODEL, "default_thinking": DEFAULT_LEVEL}


class BriefingRequest(BaseModel):
    targets: dict[str, float] | None = None


@router.post("/briefing")
def chat_briefing(req: BriefingRequest, db: Session = Depends(get_db)):
    """'What changed' summary, computed from the database (no model call, no cost)."""
    return briefing(db, req.targets)


@router.post("/usage/import")
async def import_console_csv(file: UploadFile = File(...)):
    """Total a usage/cost CSV exported from the Anthropic Console; the browser stores it as the spending baseline."""
    raw = await file.read(5 * 1024 * 1024 + 1)
    if len(raw) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="That file is too large for a usage export.")
    try:
        return parse_console_csv(raw.decode("utf-8", errors="replace"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/usage")
def chat_usage(since: str | None = None, credit_since: str | None = None, db: Session = Depends(get_db)):
    """Assistant spend: this app's own all-time ledger, plus the real Anthropic account totals if an Admin key is set."""
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    rows = db.query(ChatUsage).order_by(ChatUsage.ts).all()

    def aware(ts):
        return ts.replace(tzinfo=timezone.utc) if ts and ts.tzinfo is None else ts

    def agg(rs):
        return {"replies": len(rs), "cost_usd": round(sum(r.cost_usd or 0.0 for r in rs), 4)}

    by_model: dict[str, dict] = {}
    for r in rows:
        m = by_model.setdefault(r.model, {"model": r.model, "replies": 0, "cost_usd": 0.0})
        m["replies"] += 1
        m["cost_usd"] += r.cost_usd or 0.0
    month = [r for r in rows if aware(r.ts) >= month_start]
    since_cost = None
    if since:                                    # spend after a moment the user picked (their account-total baseline)
        try:
            cut = datetime.fromisoformat(since.replace("Z", "+00:00"))
            cut = cut if cut.tzinfo else cut.replace(tzinfo=timezone.utc)
            since_cost = round(sum(r.cost_usd or 0.0 for r in rows if aware(r.ts) > cut), 4)
        except ValueError:
            since_cost = None
    credit_since_cost = None
    if credit_since:
        try:
            cut2 = datetime.fromisoformat(credit_since.replace("Z", "+00:00"))
            cut2 = cut2 if cut2.tzinfo else cut2.replace(tzinfo=timezone.utc)
            credit_since_cost = round(sum(r.cost_usd or 0.0 for r in rows if aware(r.ts) > cut2), 4)
        except ValueError:
            credit_since_cost = None
    return {
        "since_cost": since_cost, "credit_since_cost": credit_since_cost,
        "month": month_start.strftime("%B %Y"), **agg(month),                      # kept for older callers
        "all_time": {**agg(rows), "since": aware(rows[0].ts).date().isoformat() if rows else None},
        "this_month": agg(month),
        "today": agg([r for r in rows if aware(r.ts) >= day_start]),
        "by_model": sorted(({**m, "cost_usd": round(m["cost_usd"], 4)} for m in by_model.values()), key=lambda x: -x["cost_usd"]),
        "anthropic": org_costs(),
    }


_ALL_TOOLS = TOOLS + [ACTION_TOOL] + CALC_TOOLS + [CREDIT_TOOL]
_WEB_SEARCH_TOOL = {"type": "web_search_20250305", "name": "web_search", "max_uses": 3}


@router.post("/message")
def chat_message(req: ChatRequest, db: Session = Depends(get_db)):
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        from fastapi import HTTPException
        raise HTTPException(status_code=500, detail="ANTHROPIC_API_KEY not set")

    targets = clean_targets(req.targets)
    # The big, stable block (portfolio + rules) is cached; per-request bits go after it so they never invalidate it.
    system = [
        {"type": "text", "text": build_context(db, redact=bool(req.redact)), "cache_control": {"type": "ephemeral"}},
        {"type": "text", "text": build_tail(req.notes, targets, bool(req.web_search))},
    ]
    tools = _ALL_TOOLS + ([_WEB_SEARCH_TOOL] if req.web_search else [])
    client = anthropic.Anthropic(api_key=api_key)

    import re

    def _hist_text(t: str) -> str:
        t = re.sub(r"<!--ow-usage:.*?-->", "", t, flags=re.S)
        t = re.sub(r"```proposal\n(.*?)\n```", lambda m: "[Proposed change shown to user; status unknown]", t, flags=re.S)
        return re.sub(r"```action\n(.*?)\n```", lambda m: "[Action card shown to user; status unknown]", t, flags=re.S)

    messages = [{"role": m.role, "content": _content_blocks(m.content, m.attachments) if m.role == "user" else _hist_text(m.content)} for m in req.history]
    messages.append({"role": "user", "content": _content_blocks(req.message, req.attachments)})
    params = build_params(req.model, req.thinking)

    def generate():
        import json
        from app.db import SessionLocal

        convo = list(messages)
        tool_db = SessionLocal()
        used = {"input": 0, "output": 0, "cache_read": 0, "cache_write": 0, "searches": 0}

        def add_usage(u) -> None:
            used["input"] += getattr(u, "input_tokens", 0) or 0
            used["output"] += getattr(u, "output_tokens", 0) or 0
            used["cache_read"] += getattr(u, "cache_read_input_tokens", 0) or 0
            used["cache_write"] += getattr(u, "cache_creation_input_tokens", 0) or 0
            st = getattr(u, "server_tool_use", None)
            used["searches"] += getattr(st, "web_search_requests", 0) or 0 if st else 0

        completed = False
        try:
            for _round in range(6):
                with _open_stream(client, params, system=system, messages=convo, tools=tools) as stream:
                    got = False
                    for text in stream.text_stream:
                        got = True
                        yield text
                    final = stream.get_final_message()
                add_usage(final.usage)

                if final.stop_reason == "refusal":
                    yield "\n\n(The model declined to answer this request. Try rephrasing, or pick a different model.)"
                    completed = True
                    break
                if final.stop_reason == "pause_turn":          # a server tool (web search) needs another turn
                    convo = convo + [{"role": "assistant", "content": final.content}]
                    continue
                tool_uses = [b for b in final.content if b.type == "tool_use"]
                if not tool_uses:
                    if final.stop_reason == "max_tokens":
                        yield "\n\n(I ran out of room while thinking. Lower the thinking level or ask a narrower question.)"
                    elif not got and _round == 0:
                        yield "(The model returned no answer — please rephrase and try again.)"
                    completed = True
                    break

                results = []
                for tu in tool_uses:
                    try:
                        if tu.name == "propose_change":
                            proposal = build_proposal(tool_db, tu.input or {})
                            yield "\n\n```proposal\n" + json.dumps(proposal, default=str) + "\n```\n\n"
                            content = f"Proposal '{proposal['title']}' was shown to the user. It is NOT applied; it only takes effect if the user clicks Apply."
                        elif tu.name == "suggest_action":
                            action = build_action(tu.input or {})
                            yield "\n\n```action\n" + json.dumps(action, default=str) + "\n```\n\n"
                            content = f"Action card '{action['title']}' was shown to the user. Nothing happens unless they click it."
                        elif tu.name == "get_credit_balance":
                            content = json.dumps(credit_info(tool_db, req.credit))
                        elif tu.name in CALC_TOOL_NAMES:
                            content = json.dumps(run_calc_tool(tu.name, tu.input or {}, tool_db, targets), default=str)
                        else:
                            raise ValueError(f"Unknown tool {tu.name}")
                        results.append({"type": "tool_result", "tool_use_id": tu.id, "content": content})
                    except ValueError as e:
                        results.append({"type": "tool_result", "tool_use_id": tu.id, "is_error": True, "content": str(e)})
                convo = convo + [{"role": "assistant", "content": final.content}, {"role": "user", "content": results}]
            else:
                yield "\n\n(I hit my step limit for one reply. Ask me to continue.)"
                completed = True
        except Exception as e:
            yield f"\n\n[Error: {e}]"
        finally:
            try:
                if used["input"] or used["output"] or used["cache_read"]:
                    cost = estimate_cost(params["model"], used["input"], used["output"], used["cache_read"], used["cache_write"], used["searches"])
                    tool_db.add(ChatUsage(model=params["model"], input_tokens=used["input"], output_tokens=used["output"],
                                          cache_read_tokens=used["cache_read"], cache_write_tokens=used["cache_write"],
                                          searches=used["searches"], cost_usd=cost))
                    tool_db.commit()
            except Exception:
                pass
            tool_db.close()
        if completed:
            cost = estimate_cost(params["model"], used["input"], used["output"], used["cache_read"], used["cache_write"], used["searches"])
            yield "\n\n<!--ow-usage:" + json.dumps({"m": params["model"], "i": used["input"], "o": used["output"], "cr": used["cache_read"],
                                                   "cw": used["cache_write"], "s": used["searches"], "c": cost}) + "-->"

    return StreamingResponse(generate(), media_type="text/plain")



class FollowupRequest(BaseModel):
    history: list[ChatMessage]


@router.post("/followups")
def chat_followups(req: FollowupRequest):
    """Suggest 3 short follow-up questions for the last exchange."""
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key or not req.history:
        return {"suggestions": []}
    convo = "\n".join(f"{m.role.upper()}: {m.content[:1500]}" for m in req.history[-4:])
    try:
        client = anthropic.Anthropic(api_key=api_key)
        resp = client.messages.create(
            model="claude-haiku-5-5",
            max_tokens=250,
            thinking={"type": "disabled"},
            system=(
                "You suggest follow-up questions a user might ask a personal-finance assistant about their own "
                "portfolio. Reply with ONLY a JSON array of exactly 3 short questions (max 8 words each). No prose."
            ),
            messages=[{"role": "user", "content": convo}],
        )
        try:                                     # these small calls cost money too
            from app.db import SessionLocal
            u = resp.usage
            with SessionLocal() as sdb:
                sdb.add(ChatUsage(model="claude-haiku-5-5", input_tokens=u.input_tokens or 0, output_tokens=u.output_tokens or 0,
                                  cache_read_tokens=getattr(u, "cache_read_input_tokens", 0) or 0, cache_write_tokens=getattr(u, "cache_creation_input_tokens", 0) or 0,
                                  cost_usd=estimate_cost("claude-haiku-5-5", u.input_tokens or 0, u.output_tokens or 0)))
                sdb.commit()
        except Exception:
            pass
        import json
        text = "".join(b.text for b in resp.content if b.type == "text").strip()
        start, end = text.find("["), text.rfind("]")
        items = json.loads(text[start : end + 1]) if start != -1 and end != -1 else []
        return {"suggestions": [str(i) for i in items][:3]}
    except Exception:
        return {"suggestions": []}
