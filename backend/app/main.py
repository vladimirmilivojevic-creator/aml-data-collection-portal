"""AML Data Collection Portal API: periodic AML/CFT risk returns from supervised banks to their supervisor."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm.exc import StaleDataError

from app.config import settings
from app.db import Base, SessionLocal, engine
from app.deps import DB
from app.routers import analytics, auth, demo, exports, submissions, surveys
from app.seed import seed_demo
from app.services import SubmissionInvalid, WorkflowError

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.auto_create_tables:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    if settings.seed_demo_data:
        async with SessionLocal() as db:
            await seed_demo(db)
    yield
    await engine.dispose()


app = FastAPI(
    title="AML Data Collection Portal API",
    version="1.0.0",
    description="Supervised banks submit periodic AML/CFT risk returns; the supervisor reviews and compares them.",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"  # answers and scores are confidential
    return response


@app.exception_handler(WorkflowError)
async def workflow_error(request: Request, exc: WorkflowError) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, status_code=409)


@app.exception_handler(StaleDataError)
async def stale_data(request: Request, exc: StaleDataError) -> JSONResponse:
    return JSONResponse(
        {"detail": "The submission was changed at the same time. Reload and try again."}, status_code=409
    )


@app.exception_handler(SubmissionInvalid)
async def submission_invalid(request: Request, exc: SubmissionInvalid) -> JSONResponse:
    return JSONResponse({"detail": str(exc), "issues": exc.issues}, status_code=422)


for router in (auth.router, surveys.router, submissions.router, analytics.router, exports.router, demo.router):
    app.include_router(router)


@app.get("/api/health", tags=["health"])
async def health(db: DB) -> dict[str, str]:
    """Used by the login page and monitoring. Also wakes the serverless database."""
    await db.execute(text("SELECT 1"))
    return {"status": "ok"}
