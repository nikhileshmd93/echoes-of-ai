"""Propose-only tools for the chat assistant.

The model can *propose* changes to manual assets, liabilities and goals. Nothing is written
here: proposals are validated, enriched with the current DB values, and streamed to the UI,
which applies them (through the normal REST endpoints) only after the user clicks Apply.
"""
import uuid

from sqlalchemy.orm import Session

from app.models import Goal, Liability, ManualAsset

ASSET_CATEGORIES = {"real_estate", "cash", "gold", "ppf", "epf", "nps", "other"}
LIABILITY_CATEGORIES = {"mortgage", "car_loan", "student_loan", "personal_loan", "credit_card", "other"}
CURRENCIES = {"USD", "INR"}

# entity -> config
ENTITIES = {
    "asset": {
        "model": ManualAsset,
        "label": "manual asset",
        "create": ["category", "name", "currency", "value", "quantity", "unit", "notes"],
        "required": ["category", "name", "value"],
        "update": ["name", "value", "quantity", "unit", "notes"],
        "name_field": "name",
    },
    "liability": {
        "model": Liability,
        "label": "liability",
        "create": ["name", "category", "currency", "balance", "interest_rate", "notes"],
        "required": ["name", "category", "balance"],
        "update": ["name", "category", "currency", "balance", "interest_rate", "notes"],
        "name_field": "name",
    },
    "goal": {
        "model": Goal,
        "label": "goal",
        "create": ["name", "target_usd", "monthly_savings_usd", "notes"],
        "required": ["name", "target_usd"],
        "update": ["name", "target_usd", "monthly_savings_usd", "notes"],
        "name_field": "name",
    },
}

NUMERIC = {"value", "quantity", "balance", "interest_rate", "target_usd", "monthly_savings_usd"}

TOOLS = [
    {
        "name": "propose_change",
        "description": (
            "Propose creating, updating or deleting ONE manual asset, liability or goal. This does NOT change "
            "any data: it shows the user a confirmation card and nothing is saved until they click Apply. "
            "Call it once per distinct change. Use the #id shown in the portfolio data for update/delete. "
            "US/India holdings, mutual funds and prices are read-only and cannot be changed with this tool."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "entity": {"type": "string", "enum": ["asset", "liability", "goal"]},
                "action": {"type": "string", "enum": ["create", "update", "delete"]},
                "id": {"type": "integer", "description": "Existing record id (required for update/delete)."},
                "fields": {
                    "type": "object",
                    "description": (
                        "For create: all known fields. For update: ONLY the fields that change. "
                        "asset: category (real_estate|cash|gold|ppf|epf|nps|other), name, currency (INR|USD), value, quantity, unit, notes. "
                        "liability: name, category (mortgage|car_loan|student_loan|personal_loan|credit_card|other), currency, balance, interest_rate (annual %), notes. "
                        "goal: name, target_usd, monthly_savings_usd, notes."
                    ),
                },
            },
            "required": ["entity", "action"],
        },
    },
]


def _clean(entity: str, fields: dict, allowed: list[str]) -> dict:
    out: dict = {}
    for k, v in (fields or {}).items():
        if k not in allowed:
            raise ValueError(f"Field '{k}' is not allowed here. Allowed: {allowed}")
        if v is None or v == "":
            continue
        if k in NUMERIC:
            try:
                v = float(v)
            except (TypeError, ValueError):
                raise ValueError(f"'{k}' must be a number")
            if k != "interest_rate" and v < 0:
                raise ValueError(f"'{k}' cannot be negative")
        elif k == "currency":
            v = str(v).upper()
            if v not in CURRENCIES:
                raise ValueError("currency must be USD or INR")
        else:
            v = str(v).strip()
        out[k] = v
    if entity == "asset" and "category" in out and out["category"] not in ASSET_CATEGORIES:
        raise ValueError(f"asset category must be one of {sorted(ASSET_CATEGORIES)}")
    if entity == "liability" and "category" in out and out["category"] not in LIABILITY_CATEGORIES:
        raise ValueError(f"liability category must be one of {sorted(LIABILITY_CATEGORIES)}")
    return out


def _row_dict(row, keys: list[str]) -> dict:
    return {k: getattr(row, k) for k in keys}


def build_proposal(db: Session, args: dict) -> dict:
    """Validate a model-supplied change and return a proposal for the UI. Raises ValueError on bad input."""
    entity = args.get("entity")
    action = args.get("action")
    cfg = ENTITIES.get(entity)
    if not cfg:
        raise ValueError("entity must be asset, liability or goal")
    if action not in {"create", "update", "delete"}:
        raise ValueError("action must be create, update or delete")
    fields = args.get("fields") or {}
    label = cfg["label"]
    proposal: dict = {"id": uuid.uuid4().hex[:12], "entity": entity, "action": action, "target_id": None, "currency": "USD"}

    if action == "create":
        after = _clean(entity, fields, cfg["create"])
        missing = [r for r in cfg["required"] if r not in after]
        if missing:
            raise ValueError(f"Missing required field(s): {missing}. Ask the user for them instead of guessing.")
        if entity == "asset":
            after.setdefault("currency", "INR")
        if entity == "liability":
            after.setdefault("currency", "USD")
        proposal["currency"] = after.get("currency", "USD") if entity != "goal" else "USD"
        proposal.update(title=f"Add {label} · {after[cfg['name_field']]}", before=None, after=after,
                        changes=[{"field": k, "before": None, "after": v} for k, v in after.items()])
        return proposal

    row_id = args.get("id")
    if not isinstance(row_id, int):
        raise ValueError("id is required for update/delete (use the #id from the portfolio data)")
    row = db.query(cfg["model"]).filter(cfg["model"].id == row_id).first()
    if not row:
        raise ValueError(f"No {label} with id {row_id}")
    name = getattr(row, cfg["name_field"])
    proposal["target_id"] = row_id
    proposal["currency"] = getattr(row, "currency", None) or "USD"

    if action == "delete":
        before = _row_dict(row, cfg["create"])
        proposal.update(title=f"Delete {label} · {name}", before=before, after=None,
                        changes=[{"field": k, "before": v, "after": None} for k, v in before.items() if v is not None])
        return proposal

    # update
    if entity == "asset" and any(k in fields for k in ("category", "currency")):
        raise ValueError("An asset's category/currency can't be edited. Propose deleting it and creating a new one instead.")
    after = _clean(entity, fields, cfg["update"])
    changes = []
    before: dict = {}
    for k, v in after.items():
        cur = getattr(row, k)
        if cur != v:
            changes.append({"field": k, "before": cur, "after": v})
            before[k] = cur
    if not changes:
        raise ValueError("That would not change anything — the record already has those values.")
    after = {c["field"]: c["after"] for c in changes}
    proposal.update(title=f"Update {label} · {name}", before=before, after=after, changes=changes)
    return proposal
