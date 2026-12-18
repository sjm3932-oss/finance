"""Unit tests for the unified KIS + Toss MCP server (no live network)."""

from __future__ import annotations

import asyncio
import importlib.util
import json
import sys
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from mcp_server import brokers  # noqa: E402
from mcp_server.auth import BearerAuthMiddleware, extract_token, is_authorized  # noqa: E402


def test_bearer_auth_helpers():
    headers = [(b"authorization", b"Bearer secret-123")]
    assert extract_token(headers) == "secret-123"
    assert is_authorized(headers, "secret-123")
    assert not is_authorized(headers, "other")
    assert not is_authorized([], "secret-123")
    assert not is_authorized([], "")
    assert is_authorized([], "", allow_unauthenticated=True)

    custom = [(b"x-mcp-token", b"secret-123")]
    assert is_authorized(custom, "secret-123")


def test_bearer_middleware_health_and_reject():
    called = False

    async def inner(scope, receive, send):
        nonlocal called
        called = True
        body = b'{"ok":true}'
        await send(
            {
                "type": "http.response.start",
                "status": 200,
                "headers": [(b"content-type", b"application/json")],
            }
        )
        await send({"type": "http.response.body", "body": body})

    mw = BearerAuthMiddleware(inner, expected_token="top-secret")

    async def run_req(path: str, headers: list[tuple[bytes, bytes]]):
        events: list[dict] = []

        async def receive():
            return {"type": "http.request", "body": b""}

        async def send(msg):
            events.append(msg)

        await mw({"type": "http", "path": path, "headers": headers}, receive, send)
        return events

    health = asyncio.run(run_req("/health", []))
    assert health[0]["status"] == 200
    assert json.loads(health[1]["body"])["service"] == "broker_mcp"
    assert not called

    unauth = asyncio.run(run_req("/mcp", []))
    assert unauth[0]["status"] == 401
    assert not called

    ok = asyncio.run(run_req("/mcp", [(b"authorization", b"Bearer top-secret")]))
    assert ok[0]["status"] == 200
    assert called


def test_mask_account():
    assert brokers.mask_account("64209634", "21") == "****9634-21"
    assert brokers.mask_account("1234", "01") == "****1234-01"


def test_get_holdings_partial_failure_still_returns_other_broker():
    kis_mock = {
        "ok": True,
        "institution": "한국투자증권",
        "env": "real",
        "accounts": [{"account": "****9634-01", "product": "01", "holdings": []}],
    }
    with (
        patch.object(brokers, "fetch_kis_holdings", return_value=kis_mock),
        patch.object(brokers, "fetch_toss_holdings", side_effect=RuntimeError("403 IP blocked")),
    ):
        res = brokers.get_holdings(broker="all")
    assert res["ok"] is True
    assert res["brokers"]["kis"] == kis_mock
    assert "403 IP blocked" in res["errors"]["toss"]


def test_get_stock_quote_kr_and_us():
    ctx = {"env": "real", "base": "https://example.com", "appkey": "k", "appsecret": "s", "token": "t"}
    with (
        patch.object(brokers, "_kis_context", return_value=(ctx, [("64209634", "01")], None)),
        patch.object(
            brokers.sync_kis,
            "kis_request",
            return_value=(
                200,
                {
                    "rt_cd": "0",
                    "output": {
                        "stck_prpr": "72000",
                        "prdy_ctrt": "1.41",
                        "prdy_vrss": "1000",
                        "stck_oprc": "71200",
                        "stck_hgpr": "72500",
                        "stck_lwpr": "71000",
                        "acml_vol": "1234567",
                    },
                },
                {},
            ),
        ),
    ):
        kr = brokers.get_stock_quote("005930")
    assert kr["currency"] == "KRW"
    assert kr["price"] == 72000.0
    assert kr["ticker"] == "005930"

    with (
        patch.object(brokers, "_kis_context", return_value=(ctx, [("64209634", "01")], None)),
        patch.object(
            brokers.sync_kis,
            "kis_request",
            side_effect=[
                (200, {"rt_cd": "0", "output": {"last": "210.5", "rate": "0.8", "diff": "1.6", "base": "208.9"}}, {}),
            ],
        ),
    ):
        us = brokers.get_stock_quote("aapl")
    assert us["currency"] == "USD"
    assert us["ticker"] == "AAPL"
    assert us["exchange"] == "NAS"
    assert us["price"] == 210.5


def test_sync_broker_accounts_delegates_cleanly():
    with (
        patch.object(brokers.sync_kis, "run_sync", return_value={"ok": True, "institution": "한국투자증권"}) as mk,
        patch.object(brokers.sync_toss, "run_sync", return_value={"ok": True, "institution": "토스증권"}) as mt,
    ):
        res = brokers.sync_broker_accounts(broker="all", user_id="user-1")
    assert res["ok"] is True
    assert res["results"]["kis"]["ok"] is True
    assert res["results"]["toss"]["ok"] is True
    mk.assert_called_once_with(user_id="user-1", require_creds=True)
    mt.assert_called_once_with(user_id="user-1")


def test_fastmcp_server_registers_tools_when_sdk_installed():
    if importlib.util.find_spec("mcp") is None:
        return
    from mcp_server.server import create_mcp_server

    mcp = create_mcp_server()
    assert mcp is not None
