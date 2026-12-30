"""Live WebSocket notification hub for real-time Drive updates."""
from __future__ import annotations

import json
from fastapi import WebSocket


class NotificationHub:
    def __init__(self) -> None:
        self._connections: set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self._connections.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self._connections.discard(ws)

    async def broadcast(self, event: str, payload: dict | None = None) -> None:
        if not self._connections:
            return
        msg = json.dumps({"event": event, "payload": payload or {}})
        dead = []
        for ws in list(self._connections):
            try:
                await ws.send_text(msg)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._connections.discard(ws)


ws_hub = NotificationHub()
