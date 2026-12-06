"""Prepare the database before the API starts: apply migrations, then add demo data if it is empty.

Docker runs it before uvicorn; Vercel runs it as the build step of production deployments.
"""

import asyncio
import os
from pathlib import Path

from alembic import command
from alembic.config import Config

from app.db import SessionLocal, engine
from app.seed import seed_demo


async def _seed() -> None:
    async with SessionLocal() as db:
        await seed_demo(db)
    await engine.dispose()


def main() -> None:
    # Vercel preview deployments (pull requests) must not migrate the production database.
    if os.environ.get("VERCEL_ENV", "production") != "production":
        print("Not a production deployment: skipping migrations and demo data.")
        return
    command.upgrade(Config(str(Path(__file__).resolve().parent.parent / "alembic.ini")), "head")
    asyncio.run(_seed())
    print("Database is migrated and has demo data.")


if __name__ == "__main__":
    main()
