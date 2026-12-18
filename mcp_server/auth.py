"""Bearer-token ASGI middleware for the Streamable HTTP MCP server."""

from __future__ import annotations

import hmac
import json
from typing import Callable


def extract_token(headers: list[tuple[bytes, bytes]]) -> str:
    """Read bearer or X-MCP-Token value from ASGI headers."""
    auth_val = ""
    custom_val = ""
    for k, v in headers:
        key = k.decode("latin-1").lower()
        if key == "authorization":
            auth_val = v.decode("latin-1").strip()
        elif key == "x-mcp-token":
            custom_val = v.decode("latin-1").strip()
    if auth_val.lower().startswith("bearer "):
        return auth_val[7:].strip()
    return custom_val


def is_authorized(
    headers: list[tuple[bytes, bytes]],
    expected_token: str,
    *,
    allow_unauthenticated: bool = False,
) -> bool:
    """Fail-closed auth check unless allow_unauthenticated is explicitly enabled."""
    expected = (expected_token or "").strip()
    if not expected:
        return bool(allow_unauthenticated)
    provided = extract_token(headers)
    if not provided:
        return False
    return hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8"))


class BearerAuthMiddleware:
    """Pure ASGI middleware protecting MCP HTTP endpoints while keeping /health open."""

    def __init__(
        self,
        app,
        *,
        expected_token: str,
        allow_unauthenticated: bool = False,
        health_handler: Callable | None = None,
    ) -> None:
        self.app = app
        self.expected_token = (expected_token or "").strip()
        self.allow_unauthenticated = bool(allow_unauthenticated)
        self.health_handler = health_handler

    async def __call__(self, scope, receive, send) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path") or ""
        if path == "/health":
            if self.health_handler is not None:
                payload = self.health_handler()
            else:
                payload = {"ok": True, "service": "broker_mcp"}
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            await send(
                {
                    "type": "http.response.start",
                    "status": 200,
                    "headers": [
                        (b"content-type", b"application/json; charset=utf-8"),
                        (b"content-length", str(len(body)).encode("ascii")),
                    ],
                }
            )
            await send({"type": "http.response.body", "body": body})
            return

        headers = scope.get("headers") or []
        if not is_authorized(
            headers,
            self.expected_token,
            allow_unauthenticated=self.allow_unauthenticated,
        ):
            msg = (
                "MCP_AUTH_TOKEN is not configured"
                if not self.expected_token
                else "Unauthorized"
            )
            body = json.dumps({"ok": False, "error": msg}).encode("utf-8")
            await send(
                {
                    "type": "http.response.start",
                    "status": 401,
                    "headers": [
                        (b"content-type", b"application/json; charset=utf-8"),
                        (b"content-length", str(len(body)).encode("ascii")),
                    ],
                }
            )
            await send({"type": "http.response.body", "body": body})
            return

        await self.app(scope, receive, send)
