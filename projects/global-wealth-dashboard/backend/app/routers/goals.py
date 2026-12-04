from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Goal

router = APIRouter(prefix="/goals", tags=["goals"])


class GoalCreate(BaseModel):
    name: str
    target_usd: float
    monthly_savings_usd: Optional[float] = None
    notes: Optional[str] = None


class GoalUpdate(BaseModel):
    name: Optional[str] = None
    target_usd: Optional[float] = None
    monthly_savings_usd: Optional[float] = None
    notes: Optional[str] = None


def _serialize(g: Goal) -> dict:
    return {
        "id": g.id,
        "name": g.name,
        "target_usd": g.target_usd,
        "monthly_savings_usd": g.monthly_savings_usd,
        "notes": g.notes,
        "created_at": g.created_at.isoformat() if g.created_at else None,
    }


@router.get("/")
def list_goals(db: Session = Depends(get_db)):
    return [_serialize(g) for g in db.query(Goal).order_by(Goal.created_at).all()]


@router.post("/")
def create_goal(body: GoalCreate, db: Session = Depends(get_db)):
    g = Goal(**body.model_dump())
    db.add(g)
    db.commit()
    db.refresh(g)
    return _serialize(g)


@router.put("/{goal_id}")
def update_goal(goal_id: int, body: GoalUpdate, db: Session = Depends(get_db)):
    g = db.query(Goal).filter(Goal.id == goal_id).first()
    if not g:
        raise HTTPException(status_code=404, detail="Goal not found")
    for field, val in body.model_dump(exclude_none=True).items():
        setattr(g, field, val)
    db.commit()
    return _serialize(g)


@router.delete("/{goal_id}")
def delete_goal(goal_id: int, db: Session = Depends(get_db)):
    g = db.query(Goal).filter(Goal.id == goal_id).first()
    if not g:
        raise HTTPException(status_code=404, detail="Goal not found")
    db.delete(g)
    db.commit()
    return {"ok": True}
