"""HOME-BMC FastAPI Application Entrypoint."""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.v1 import admin, auth, nodes, office, shares, versions
from app.core.config import get_settings
from app.core.database import AsyncSessionLocal, Base, engine
from app.services.seed import seed_database
from app.services.ws_hub import ws_hub


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as db:
        await seed_database(db)
    yield


settings = get_settings()
app = FastAPI(
    title="HOME-BMC API",
    description="On-Premise Cloud Drive & Collaborative Office Suite (ICTBMC-HOME-SRS-2026-001)",
    version="1.0.0",
    docs_url="/api/v1/docs",
    openapi_url="/api/v1/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:3001",
        "http://localhost:8080",
        "http://localhost:8081",
        "http://localhost:8090",
        "http://localhost:8091",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response: Response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


@app.get("/health/live", tags=["Health"])
async def health_live():
    return {"status": "ok", "service": settings.APP_NAME}


@app.get("/health/ready", tags=["Health"])
async def health_ready():
    async with AsyncSessionLocal() as db:
        await db.execute(text("SELECT 1"))
    return {"status": "ready", "service": settings.APP_NAME}


@app.websocket("/ws/notifications")
async def ws_notifications(websocket: WebSocket):
    await ws_hub.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_hub.disconnect(websocket)


# Register v1 API routers
for r in (auth.router, nodes.router, office.router, versions.router, shares.router, admin.router):
    app.include_router(r, prefix="/api/v1")
