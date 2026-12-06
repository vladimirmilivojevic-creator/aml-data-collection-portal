"""Test setup.

Tests use SQLite by default (no services needed). CI runs the same tests against PostgreSQL
by setting DATABASE_URL. Every test starts from the seeded demo data, so tests are independent.
"""

import asyncio
import os
import shutil
from pathlib import Path

# Settings are read at import time, so configure the environment first.
os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///./test.db")
os.environ["DB_POOL"] = "false"
os.environ["BCRYPT_ROUNDS"] = "4"
os.environ["AUTO_CREATE_TABLES"] = "false"
os.environ["SEED_DEMO_DATA"] = "false"  # the fixtures below seed the database

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import DEMO_PASSWORD, seed_demo  # noqa: E402

IS_SQLITE = os.environ["DATABASE_URL"].startswith("sqlite")
SQLITE_FILE = Path("test.db")
SQLITE_TEMPLATE = Path("test-template.db")

OPEN_PERIOD = "2026-H1"
PREVIOUS_PERIOD = "2025-H2"


async def _reset_and_seed() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    async with SessionLocal() as db:
        await seed_demo(db)


@pytest.fixture(scope="session")
def seeded_template():
    """With SQLite we seed once and copy the file for every test (much faster)."""
    if IS_SQLITE:
        asyncio.run(_reset_and_seed())
        shutil.copy(SQLITE_FILE, SQLITE_TEMPLATE)
        yield
        SQLITE_TEMPLATE.unlink(missing_ok=True)
    else:
        yield


@pytest.fixture
def client(seeded_template):
    if IS_SQLITE:
        shutil.copy(SQLITE_TEMPLATE, SQLITE_FILE)
    else:
        asyncio.run(_reset_and_seed())
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def run_db():
    """Run an async function with its own database session, e.g. to look at rows directly."""

    def run(coro_factory):
        async def runner():
            async with SessionLocal() as db:
                return await coro_factory(db)

        return asyncio.run(runner())

    return run


def login(client: TestClient, email: str, password: str = DEMO_PASSWORD) -> dict[str, str]:
    response = client.post("/api/auth/login", data={"username": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture
def supervisor(client):
    return login(client, "supervisor@authority.demo")


@pytest.fixture
def danube(client):
    """Form filler of Danube Commercial Bank: draft with errors in the open period."""
    return login(client, "mlro@dcb.demo")


@pytest.fixture
def alpenland(client):
    """Form filler of Alpenland Savings Bank: returned by the supervisor in the open period."""
    return login(client, "mlro@alp.demo")


@pytest.fixture
def marchfeld(client):
    """Form filler of Marchfeld Farmers Bank: has not started the open period."""
    return login(client, "mlro@mfb.demo")


def period_id(client: TestClient, headers: dict[str, str], label: str) -> int:
    periods = client.get("/api/periods", headers=headers).json()
    return next(p["id"] for p in periods if p["label"] == label)


def open_return(client: TestClient, headers: dict[str, str]) -> dict:
    """The form filler's submission for the open period (created if needed)."""
    response = client.post(f"/api/periods/{period_id(client, headers, OPEN_PERIOD)}/submission", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()
