from fastapi import APIRouter, HTTPException, status

from app.config import settings
from app.deps import DB, Supervisor
from app.seed import reset_demo

router = APIRouter(prefix="/api/demo", tags=["demo"])


@router.post("/reset", status_code=status.HTTP_204_NO_CONTENT)
async def reset(db: DB, user: Supervisor) -> None:
    """Put the public demo back to its starting state. Disabled outside demo mode."""
    if not settings.demo_mode:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    await reset_demo(db)
