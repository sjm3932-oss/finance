"""FastMCP server exposing KIS & Toss Securities tools over stdio or Streamable HTTP."""

from __future__ import annotations

import argparse
import inspect
import os
from typing import Any, Literal

from dotenv import load_dotenv

from mcp_server import brokers
from mcp_server.auth import BearerAuthMiddleware

load_dotenv()

SERVER_NAME = "broker_mcp"


def create_mcp_server():
    from mcp.server.fastmcp import FastMCP

    kwargs: dict[str, Any] = {}
    sig = inspect.signature(FastMCP.__init__)
    if "stateless_http" in sig.parameters:
        kwargs["stateless_http"] = True
    if "json_response" in sig.parameters:
        kwargs["json_response"] = True

    mcp = FastMCP(SERVER_NAME, **kwargs)

    @mcp.tool()
    def broker_status() -> dict[str, Any]:
        """Check KIS/Toss API configuration, egress IP, and recent sync job status."""
        return brokers.get_broker_status()

    @mcp.tool()
    def get_holdings(
        broker: Literal["kis", "toss", "all"] = "all",
        product: str | None = None,
    ) -> dict[str, Any]:
        """Fetch live brokerage holdings and cash balances from KIS, Toss, or both.

        Args:
            broker: 'kis' (한국투자증권), 'toss' (토스증권), or 'all'.
            product: Optional KIS product code filter ('01' 위탁, '21' ISA, '22' 개인연금, '29' 퇴직연금).
        """
        return brokers.get_holdings(broker=broker, product=product)

    @mcp.tool()
    def get_recent_trades(
        broker: Literal["kis", "toss", "all"] = "all",
        lookback_days: int = 30,
        product: str | None = None,
    ) -> dict[str, Any]:
        """Fetch recent filled buy/sell orders from KIS, Toss, or both (inquiry only).

        Args:
            broker: 'kis', 'toss', or 'all'.
            lookback_days: Number of days to look back (1-365).
            product: Optional KIS product code filter ('01', '21', '22', '29').
        """
        return brokers.get_recent_trades(
            broker=broker, lookback_days=lookback_days, product=product
        )

    @mcp.tool()
    def get_dividends(
        lookback_days: int = 90,
        product: str | None = None,
    ) -> dict[str, Any]:
        """Fetch domestic and overseas dividend payouts from KIS Open API.

        Args:
            lookback_days: Number of days to look back (1-365).
            product: Optional KIS product code filter ('01', '21', '22', '29').
        """
        return brokers.get_dividends(lookback_days=lookback_days, product=product)

    @mcp.tool()
    def get_stock_quote(ticker: str, exchange: str | None = None) -> dict[str, Any]:
        """Fetch a real-time stock/ETF quote from KIS Open API.

        Args:
            ticker: 6-digit KRX code (e.g. '005930') or US symbol (e.g. 'AAPL', 'NVDA').
            exchange: Optional US exchange code ('NAS', 'NYS', 'AMS').
        """
        return brokers.get_stock_quote(ticker=ticker, exchange=exchange)

    @mcp.tool()
    def sync_broker_accounts(
        broker: Literal["kis", "toss", "all"] = "all",
        user_id: str | None = None,
    ) -> dict[str, Any]:
        """Synchronize live KIS/Toss holdings, cash, trades, and dividends into Supabase DB."""
        return brokers.sync_broker_accounts(broker=broker, user_id=user_id)

    return mcp


def build_http_app():
    """Create the authenticated ASGI app serving MCP Streamable HTTP + /health."""
    mcp = create_mcp_server()
    if hasattr(mcp, "streamable_http_app"):
        # Allow any host by disabling MCP's default strict transport_security
        try:
            from mcp.server.transport_security import TransportSecuritySettings
            inner = mcp.streamable_http_app(transport_security=TransportSecuritySettings(allowed_hosts=["*"]))
        except ImportError:
            inner = mcp.streamable_http_app()
    elif hasattr(mcp, "http_app"):
        inner = mcp.http_app()
    else:
        raise RuntimeError("Installed mcp package does not expose streamable_http_app()")

    # Fallback: manually strip Starlette's TrustedHostMiddleware if present
    if hasattr(inner, "user_middleware"):
        inner.user_middleware = [
            m for m in inner.user_middleware 
            if "TrustedHostMiddleware" not in str(m.cls)
        ]
        if hasattr(inner, "build_middleware_stack"):
            inner.middleware_stack = inner.build_middleware_stack()


    token = os.getenv("MCP_AUTH_TOKEN", "").strip()
    allow_unauth = os.getenv("MCP_ALLOW_UNAUTHENTICATED", "").strip() in {"1", "true", "yes"}
    return BearerAuthMiddleware(
        inner,
        expected_token=token,
        allow_unauthenticated=allow_unauth,
        health_handler=lambda: {
            "ok": True,
            "service": SERVER_NAME,
            "auth_required": not allow_unauth,
            "auth_configured": bool(token),
        },
    )


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Run 부자뚱 KIS+Toss MCP server")
    parser.add_argument(
        "--transport",
        choices=["stdio", "streamable-http"],
        default=os.getenv("MCP_TRANSPORT", "stdio"),
    )
    parser.add_argument("--host", default=os.getenv("MCP_HOST", "0.0.0.0"))
    parser.add_argument("--port", type=int, default=int(os.getenv("MCP_PORT", "8765")))
    args = parser.parse_args(argv)

    if args.transport == "stdio":
        mcp = create_mcp_server()
        mcp.run(transport="stdio")
        return

    import uvicorn

    app = build_http_app()
    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
