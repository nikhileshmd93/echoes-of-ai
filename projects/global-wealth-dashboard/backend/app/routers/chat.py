import os
from datetime import date

import anthropic
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Goal, Liability, ManualAsset, NAVCache
from app.services.fx import get_usd_to_inr
from app.services.india_networth import calculate_india_networth
from app.services.networth import calculate_us_networth
from app.services.chat_tools import TOOLS, build_proposal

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


def _build_portfolio_context(db: Session) -> str:
    fx = get_usd_to_inr(db) or 84.0
    us = calculate_us_networth(db)
    india = calculate_india_networth(db)

    assets = db.query(ManualAsset).all()
    liabilities = db.query(Liability).all()
    goals = db.query(Goal).all()

    # --- US holdings ---
    us_lines = []
    for h in us["holdings"]:
        pnl = ""
        if h["avg_cost_usd"] and h["price_usd"]:
            gain = (h["price_usd"] - h["avg_cost_usd"]) / h["avg_cost_usd"] * 100
            pnl = f", gain {gain:+.1f}%"
        label = "RSU" if h["is_rsu"] else h["account_type"]
        us_lines.append(
            f"  {h['ticker']} {h['quantity']:.4g} shares @ ${h['price_usd']:.2f} = ${h['value_usd']:,.0f} [{h['brokerage']}/{label}{pnl}]"
        )
    us_total = us["total_usd"]

    # --- India MF ---
    mf_lines = []
    for h in india["mf_holdings"]:
        nav = h["nav_inr"] or 0
        val = h["value_inr"] or 0
        pnl = ""
        if h["pnl_inr"] is not None:
            pnl = f", P&L ₹{h['pnl_inr']:,.0f}"
        mf_lines.append(f"  {h['scheme_name']}: {h['units']:.3f} units @ ₹{nav:.4g} = ₹{val:,.0f}{pnl}")
    india_mf_total = india["mf_total_inr"]

    # --- India equity ---
    eq_lines = []
    for h in india["equity_holdings"]:
        val = h["value_inr"] or 0
        eq_lines.append(f"  {h['security_name']} ({h['isin']}): {h['quantity']:.4g} shares @ ₹{h['price_inr'] or 0:.2f} = ₹{val:,.0f}")
    india_eq_total = india["equity_total_inr"]

    # --- Manual assets ---
    asset_lines = []
    assets_usd_total = 0.0
    for a in assets:
        val_usd = a.value if a.currency == "USD" else a.value / fx
        assets_usd_total += val_usd
        qty = f" ({a.quantity:.4g} {a.unit})" if a.quantity and a.unit else ""
        asset_lines.append(f"  #{a.id} {a.name} [{a.category}]: {a.currency} {a.value:,.0f}{qty}")

    # --- Liabilities ---
    liab_lines = []
    liab_usd_total = 0.0
    for l in liabilities:
        val_usd = l.balance if l.currency == "USD" else l.balance / fx
        liab_usd_total += val_usd
        rate = f" @ {l.interest_rate}%" if l.interest_rate else ""
        liab_lines.append(f"  #{l.id} {l.name} [{l.category}]: {l.currency} {l.balance:,.0f}{rate}")

    # --- Goals ---
    goal_lines = []
    net_worth_usd = us_total + (india["total_inr"] / fx) + assets_usd_total - liab_usd_total
    for g in goals:
        pct = net_worth_usd / g.target_usd * 100
        goal_lines.append(
            f"  #{g.id} {g.name}: target ${g.target_usd:,.0f}, saving ${g.monthly_savings_usd or 0:,.0f}/mo, current progress {pct:.1f}%"
        )

    today = date.today().isoformat()

    return f"""You are a personal finance assistant for this user's Global Wealth Dashboard dashboard.
Today: {today}
FX rate: 1 USD = ₹{fx:.2f}

=== NET WORTH SUMMARY ===
US stocks: ${us_total:,.0f}
India MF: ₹{india_mf_total:,.0f} (${india_mf_total/fx:,.0f})
India equity: ₹{india_eq_total:,.0f} (${india_eq_total/fx:,.0f})
Manual assets: ~${assets_usd_total:,.0f}
Liabilities: -${liab_usd_total:,.0f}
TOTAL NET WORTH: ~${net_worth_usd:,.0f} (~₹{net_worth_usd*fx:,.0f})

=== US HOLDINGS ===
{chr(10).join(us_lines) if us_lines else "  (none)"}

=== INDIA MUTUAL FUNDS ===
{chr(10).join(mf_lines) if mf_lines else "  (none)"}

=== INDIA EQUITY (DEMAT) ===
{chr(10).join(eq_lines) if eq_lines else "  (none)"}

=== MANUAL ASSETS ===
{chr(10).join(asset_lines) if asset_lines else "  (none)"}

=== LIABILITIES ===
{chr(10).join(liab_lines) if liab_lines else "  (none)"}

=== GOALS ===
{chr(10).join(goal_lines) if goal_lines else "  (none)"}

Answer questions about this portfolio concisely. Use ₹ for INR and $ for USD. \
Be direct and specific with numbers from the data above. If you don't know something not in the data, say so.

Formatting: use Markdown (short headings, bullets, tables). When a visual would help (allocation split, \
ranking, comparison), you may include ONE chart as a fenced code block with language `chart` containing JSON, e.g.
```chart
{{"type":"donut","title":"Allocation","data":[{{"label":"US stocks","value":378921}},{{"label":"India MF","value":95968}}]}}
```
Valid types: "donut" (parts of a whole) and "bar" (ranking). Values are plain numbers (no currency symbols), \
at most 8 items, and the chart JSON must be valid. Put a one-line takeaway after the chart.

Making changes: you can PROPOSE changes to manual assets, liabilities and goals with the propose_change tool. \
Proposing does not save anything: the user sees a confirmation card and must click Apply. Rules: (1) only use it when \
the user clearly asks to add/update/remove something; (2) if a required detail is missing (value, currency, category) \
ask a short question instead of guessing; (3) for attached files, propose one change per row and tell the user to \
review each card; (4) never say a change has been made — say you've proposed it and it needs their confirmation; \
(5) US/India holdings, funds and prices are read-only: if asked to change those, explain they must use the Holdings \
pages. Record ids appear as #id in the data above."""


@router.post("/message")
def chat_message(req: ChatRequest, db: Session = Depends(get_db)):
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        from fastapi import HTTPException
        raise HTTPException(status_code=500, detail="ANTHROPIC_API_KEY not set")

    system_prompt = _build_portfolio_context(db)
    client = anthropic.Anthropic(api_key=api_key)

    import re

    def _hist_text(t: str) -> str:
        return re.sub(r"```proposal\n(.*?)\n```", lambda m: "[Proposed change shown to user; status unknown]", t, flags=re.S)

    messages = [{"role": m.role, "content": _content_blocks(m.content, m.attachments) if m.role == "user" else _hist_text(m.content)} for m in req.history]
    messages.append({"role": "user", "content": _content_blocks(req.message, req.attachments)})

    def generate():
        import json
        from app.db import SessionLocal

        convo = list(messages)
        tool_db = SessionLocal()
        try:
            for _round in range(4):
                with client.messages.stream(
                    model="claude-sonnet-5-5",
                    max_tokens=4096,
                    thinking={"type": "between_tools"},
                    system=system_prompt,
                    messages=convo,
                    tools=TOOLS,
                ) as stream:
                    got = False
                    for text in stream.text_stream:
                        got = True
                        yield text
                    final = stream.get_final_message()

                tool_uses = [b for b in final.content if b.type == "tool_use"]
                if not tool_uses:
                    if not got and _round == 0:
                        yield "(The model returned no answer — please rephrase and try again.)"
                    return

                results = []
                for tu in tool_uses:
                    try:
                        proposal = build_proposal(tool_db, tu.input or {})
                        yield "\n\n```proposal\n" + json.dumps(proposal, default=str) + "\n```\n\n"
                        results.append({"type": "tool_result", "tool_use_id": tu.id,
                                        "content": f"Proposal '{proposal['title']}' was shown to the user. It is NOT applied; it only takes effect if the user clicks Apply."})
                    except ValueError as e:
                        results.append({"type": "tool_result", "tool_use_id": tu.id, "is_error": True, "content": str(e)})
                convo = convo + [{"role": "assistant", "content": final.content}, {"role": "user", "content": results}]
        except Exception as e:
            yield f"\n\n[Error: {e}]"
        finally:
            tool_db.close()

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
        import json
        text = "".join(b.text for b in resp.content if b.type == "text").strip()
        start, end = text.find("["), text.rfind("]")
        items = json.loads(text[start : end + 1]) if start != -1 and end != -1 else []
        return {"suggestions": [str(i) for i in items][:3]}
    except Exception:
        return {"suggestions": []}
