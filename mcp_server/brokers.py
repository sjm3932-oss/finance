"""Unified Korea Investment (KIS) & Toss Securities MCP service helpers.

Reuses the existing tested mapping/sync logic in `scripts/kis_client.py`,
`scripts/sync_kis.py`, `scripts/toss_client.py`, and `scripts/sync_toss.py`
without duplicating broker protocol details. Inquiry + DB sync only (no orders).
"""

from __future__ import annotations

import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Literal

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

load_dotenv(ROOT / ".env")

import kis_client  # noqa: E402
import sync_kis  # noqa: E402
import sync_toss  # noqa: E402
import toss_client  # noqa: E402

BrokerChoice = Literal["kis", "toss", "all"]
_KR_TICKER_RE = re.compile(r"^\d{6}$")


def mask_account(cano: str, prod: str) -> str:
    digits = "".join(ch for ch in str(cano or "") if ch.isdigit())
    tail = digits[-4:] if len(digits) >= 4 else digits
    return f"****{tail}-{prod}"


def _optional_supabase():
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        return None
    try:
        return sync_toss.supabase()
    except Exception:
        return None


def _kis_context() -> tuple[dict[str, Any], list[tuple[str, str]], Any]:
    appkey, appsecret, env, accounts = sync_kis.kis_credentials()
    if not appkey or not appsecret:
        raise RuntimeError(
            "한투 앱키/앱시크릿이 설정되지 않았습니다 (KIS_APP_KEY / KIS_APP_SECRET 또는 kis_api_settings)."
        )
    if not accounts:
        raise RuntimeError("한투 계좌 목록이 비어 있습니다 (KIS_ACCOUNTS 또는 kis_api_settings).")
    db = _optional_supabase()
    base = kis_client.kis_base(env)
    token = sync_kis.issue_token(appkey, appsecret, base, db=db)
    ctx = {
        "env": env,
        "base": base,
        "appkey": appkey,
        "appsecret": appsecret,
        "token": token,
    }
    return ctx, accounts, db


def _toss_token() -> str:
    client_id = os.getenv("TOSS_CLIENT_ID", "").strip()
    client_secret = os.getenv("TOSS_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        raise RuntimeError("토스 인증 정보가 설정되지 않았습니다 (TOSS_CLIENT_ID / TOSS_CLIENT_SECRET).")
    return sync_toss.issue_token(client_id, client_secret)


def _toss_brokerage_accounts(token: str) -> list[dict[str, Any]]:
    status, payload = sync_toss.toss_request("GET", "/api/v1/accounts", token=token)
    if status != 200:
        raise RuntimeError(toss_client.humanize_toss_error(status, payload))
    accounts = (payload or {}).get("result") or []
    brokerage = [a for a in accounts if a.get("accountType") in (None, "BROKERAGE")]
    return brokerage or accounts


def get_broker_status() -> dict[str, Any]:
    """Check KIS/Toss configuration, public egress IP, and recent worker/job status."""
    db = _optional_supabase()
    kis_key, kis_secret, kis_env, kis_accts = sync_kis.kis_credentials()
    toss_id = os.getenv("TOSS_CLIENT_ID", "").strip()
    toss_secret = os.getenv("TOSS_CLIENT_SECRET", "").strip()

    egress_ip = sync_toss.public_ip()
    worker = None
    last_toss = None
    last_kis = None
    if db is not None:
        try:
            worker_rows = (
                db.table("toss_sync_worker")
                .select("public_ip,seen_at")
                .eq("id", 1)
                .execute()
                .data
                or []
            )
            worker = worker_rows[0] if worker_rows else None
        except Exception:
            worker = None
        try:
            rows = (
                db.table("toss_sync_jobs")
                .select("status,finished_at,error")
                .order("created_at", desc=True)
                .limit(1)
                .execute()
                .data
                or []
            )
            last_toss = rows[0] if rows else None
        except Exception:
            last_toss = None
        try:
            rows = (
                db.table("kis_sync_jobs")
                .select("status,finished_at,error")
                .order("created_at", desc=True)
                .limit(1)
                .execute()
                .data
                or []
            )
            last_kis = rows[0] if rows else None
        except Exception:
            last_kis = None

    return {
        "ok": True,
        "egress_ip": egress_ip,
        "kis": {
            "configured": bool(kis_key and kis_secret and kis_accts),
            "env": kis_env,
            "accounts": [
                {
                    "account": mask_account(cano, prod),
                    "product": prod,
                    "label": kis_client.product_label(prod),
                }
                for cano, prod in kis_accts
            ],
            "last_job": last_kis,
        },
        "toss": {
            "configured": bool(toss_id and toss_secret),
            "worker": worker,
            "last_job": last_toss,
        },
    }


def fetch_kis_holdings(product: str | None = None) -> dict[str, Any]:
    """Fetch live KIS holdings + cash across configured products (01/21/22/29)."""
    ctx, accounts, _db = _kis_context()
    wanted = str(product or "").strip().zfill(2) if product else None
    selected = [(c, p) for c, p in accounts if not wanted or p == wanted]
    if not selected:
        raise RuntimeError(f"요청한 한투 상품코드({wanted}) 계좌가 설정에 없습니다.")

    items: list[dict[str, Any]] = []
    for i, (cano, prod) in enumerate(selected):
        if i:
            time.sleep(0.35)
        kr_hold: list[dict[str, Any]] = []
        us_hold: list[dict[str, Any]] = []
        kr_cash = 0.0
        ov_cash = 0.0
        usd_cash = 0.0
        notes: list[str] = []

        try:
            kr_hold, kr_cash = sync_kis.fetch_domestic_balance(ctx, cano, prod)
        except Exception as exc:
            notes.append(f"국내잔고: {exc}")

        if prod == "21":
            try:
                ov = sync_kis.fetch_account_overview(ctx, cano, prod)
                if ov.get("ok"):
                    ov_cash = ov["cash"]
                    if not kr_hold and ov["nass"] > 0:
                        kr_hold.append(
                            {
                                "ticker": kis_client.ISA_FUND_TICKER,
                                "name": kis_client.ISA_FUND_HOLDING_NAME,
                                "quantity": 1.0,
                                "avg_price": ov["nass"],
                                "currency": "KRW",
                                "last_price": ov["nass"],
                            }
                        )
            except Exception as exc:
                notes.append(f"ISA개요: {exc}")

        try:
            us_hold = sync_kis.fetch_overseas_balance(ctx, cano, prod)
        except Exception as exc:
            notes.append(f"해외잔고: {exc}")

        try:
            usd_cash = sync_kis.fetch_overseas_cash(ctx, cano, prod)
        except Exception as exc:
            notes.append(f"외화예수금: {exc}")

        items.append(
            {
                "account": mask_account(cano, prod),
                "product": prod,
                "label": kis_client.product_label(prod),
                "cash_krw": kr_cash + ov_cash,
                "cash_usd": usd_cash,
                "holdings": kr_hold + us_hold,
                "notes": notes,
            }
        )

    return {"ok": True, "institution": kis_client.INSTITUTION, "env": ctx["env"], "accounts": items}


def fetch_toss_holdings() -> dict[str, Any]:
    """Fetch live Toss Securities holdings, cash buying power, and USD/KRW rate."""
    token = _toss_token()
    brokerage = _toss_brokerage_accounts(token)
    if not brokerage:
        raise RuntimeError("토스 Open API에 연결된 증권 계좌가 없습니다.")

    usdkrw = None
    fx_status, fx_payload = sync_toss.toss_request(
        "GET",
        "/api/v1/exchange-rate",
        token=token,
        query={"baseCurrency": "USD", "quoteCurrency": "KRW"},
    )
    if fx_status == 200:
        res = (fx_payload or {}).get("result") or {}
        raw_rate = res.get("midRate") or res.get("rate")
        if raw_rate:
            usdkrw = toss_client.to_number(raw_rate)

    items: list[dict[str, Any]] = []
    for i, acct in enumerate(brokerage):
        seq = acct.get("accountSeq")
        if seq is None:
            continue
        if i:
            time.sleep(0.5)
        hs, hp = sync_toss.toss_request("GET", "/api/v1/holdings", token=token, account_seq=int(seq))
        if hs != 200:
            raise RuntimeError(toss_client.humanize_toss_error(hs, hp))
        raw_items = ((hp or {}).get("result") or {}).get("items") or []
        mapped = [m for row in raw_items if (m := toss_client.map_holding(row))]

        cash = {"KRW": 0.0, "USD": 0.0}
        for ccy in ("KRW", "USD"):
            cs, cp = sync_toss.toss_request(
                "GET",
                "/api/v1/buying-power",
                token=token,
                account_seq=int(seq),
                query={"currency": ccy},
            )
            if cs == 200:
                cash[ccy] = toss_client.to_number(((cp or {}).get("result") or {}).get("cashBuyingPower"))

        items.append(
            {
                "account_seq": int(seq),
                "cash_krw": cash["KRW"],
                "cash_usd": cash["USD"],
                "holdings": mapped,
            }
        )

    return {"ok": True, "institution": toss_client.INSTITUTION, "usdkrw": usdkrw, "accounts": items}


def get_holdings(broker: BrokerChoice = "all", product: str | None = None) -> dict[str, Any]:
    """Query live holdings and cash balances from KIS, Toss, or both."""
    out: dict[str, Any] = {"ok": True, "brokers": {}, "errors": {}}
    if broker in ("kis", "all"):
        try:
            out["brokers"]["kis"] = fetch_kis_holdings(product=product)
        except Exception as exc:
            out["errors"]["kis"] = str(exc)
    if broker in ("toss", "all"):
        try:
            out["brokers"]["toss"] = fetch_toss_holdings()
        except Exception as exc:
            out["errors"]["toss"] = str(exc)
    out["ok"] = bool(out["brokers"]) or not out["errors"]
    return out


def fetch_kis_trades(lookback_days: int = 30, product: str | None = None) -> dict[str, Any]:
    ctx, accounts, _db = _kis_context()
    days = max(1, min(int(lookback_days), 365))
    start, end = kis_client.lookback_range(days)
    wanted = str(product or "").strip().zfill(2) if product else None
    selected = [(c, p) for c, p in accounts if not wanted or p == wanted]

    fills: list[dict[str, Any]] = []
    errors: list[str] = []
    for cano, prod in selected:
        for label, fn in (
            ("국내체결", sync_kis.fetch_domestic_fills),
            ("해외체결", sync_kis.fetch_overseas_fills),
        ):
            try:
                for row in fn(ctx, cano, prod, start, end):
                    item = dict(row)
                    item["account"] = mask_account(cano, prod)
                    item["product"] = prod
                    fills.append(item)
            except Exception as exc:
                errors.append(f"{prod} {label}: {exc}")

    fills.sort(key=lambda r: str(r.get("trade_date") or ""), reverse=True)
    return {"ok": True, "institution": kis_client.INSTITUTION, "trades": fills, "errors": errors}


def fetch_toss_trades(lookback_days: int = 30) -> dict[str, Any]:
    token = _toss_token()
    brokerage = _toss_brokerage_accounts(token)
    days = max(1, min(int(lookback_days), 365))
    from_date = sync_toss._kst_from(days)
    to_date = sync_toss._kst_today()

    fills: list[dict[str, Any]] = []
    for acct in brokerage:
        seq = acct.get("accountSeq")
        if seq is None:
            continue
        raw_orders = sync_toss.fetch_closed_orders(
            token, int(seq), from_date=from_date, to_date=to_date
        )
        for order in raw_orders:
            mapped = toss_client.map_filled_order(order)
            if mapped:
                mapped["account_seq"] = int(seq)
                fills.append(mapped)

    fills.sort(key=lambda r: str(r.get("trade_date") or ""), reverse=True)
    return {"ok": True, "institution": toss_client.INSTITUTION, "trades": fills}


def get_recent_trades(
    broker: BrokerChoice = "all",
    lookback_days: int = 30,
    product: str | None = None,
) -> dict[str, Any]:
    """Query recent filled buy/sell orders from KIS, Toss, or both."""
    out: dict[str, Any] = {"ok": True, "lookback_days": lookback_days, "brokers": {}, "errors": {}}
    if broker in ("kis", "all"):
        try:
            out["brokers"]["kis"] = fetch_kis_trades(lookback_days=lookback_days, product=product)
        except Exception as exc:
            out["errors"]["kis"] = str(exc)
    if broker in ("toss", "all"):
        try:
            out["brokers"]["toss"] = fetch_toss_trades(lookback_days=lookback_days)
        except Exception as exc:
            out["errors"]["toss"] = str(exc)
    out["ok"] = bool(out["brokers"]) or not out["errors"]
    return out


def get_dividends(lookback_days: int = 90, product: str | None = None) -> dict[str, Any]:
    """Query KIS domestic & overseas dividends over the given lookback window."""
    ctx, accounts, _db = _kis_context()
    days = max(1, min(int(lookback_days), 365))
    start, end = kis_client.lookback_range(days)
    wanted = str(product or "").strip().zfill(2) if product else None
    selected = [(c, p) for c, p in accounts if not wanted or p == wanted]

    divs: list[dict[str, Any]] = []
    errors: list[str] = []
    for cano, prod in selected:
        for label, fn in (
            ("국내배당", sync_kis.fetch_domestic_dividends),
            ("해외배당", sync_kis.fetch_overseas_dividends),
        ):
            try:
                for row in fn(ctx, cano, prod, start, end):
                    item = dict(row)
                    item["account"] = mask_account(cano, prod)
                    item["product"] = prod
                    divs.append(item)
            except Exception as exc:
                errors.append(f"{prod} {label}: {exc}")

    divs.sort(key=lambda r: str(r.get("pay_date") or ""), reverse=True)
    return {"ok": True, "institution": kis_client.INSTITUTION, "dividends": divs, "errors": errors}


def get_stock_quote(ticker: str, exchange: str | None = None) -> dict[str, Any]:
    """Fetch a live stock/ETF quote from KIS Open API (KR 6-digit or US symbol)."""
    raw = str(ticker or "").strip().upper()
    if not raw:
        raise ValueError("ticker is required")

    ctx, _accounts, _db = _kis_context()
    kr = kis_client.normalize_kr_ticker(raw)
    if _KR_TICKER_RE.match(kr):
        status, payload, _hdrs = sync_kis.kis_request(
            "GET",
            "/uapi/domestic-stock/v1/quotations/inquire-price",
            base=ctx["base"],
            appkey=ctx["appkey"],
            appsecret=ctx["appsecret"],
            token=ctx["token"],
            tr_id="FHKST01010100",
            query={"FID_COND_MRKT_DIV_CODE": "J", "FID_INPUT_ISCD": kr},
        )
        if status != 200 or str((payload or {}).get("rt_cd") or "0") not in {"0", "0.0"}:
            raise RuntimeError(kis_client.humanize_kis_error(status, payload))
        out = (payload or {}).get("output") or {}
        return {
            "ok": True,
            "source": "kis",
            "ticker": kr,
            "currency": "KRW",
            "price": kis_client.to_number(out.get("stck_prpr")),
            "change_rate_pct": kis_client.to_number(out.get("prdy_ctrt")),
            "change_amount": kis_client.to_number(out.get("prdy_vrss")),
            "open": kis_client.to_number(out.get("stck_oprc")),
            "high": kis_client.to_number(out.get("stck_hgpr")),
            "low": kis_client.to_number(out.get("stck_lwpr")),
            "volume": kis_client.to_number(out.get("acml_vol")),
        }

    us = kis_client.normalize_us_ticker(raw)
    exchanges = [exchange.strip().upper()] if exchange else ["NAS", "NYS", "AMS"]
    last_err = ""
    for excd in exchanges:
        status, payload, _hdrs = sync_kis.kis_request(
            "GET",
            "/uapi/overseas-price/v1/quotations/price",
            base=ctx["base"],
            appkey=ctx["appkey"],
            appsecret=ctx["appsecret"],
            token=ctx["token"],
            tr_id="HHDFS00000300",
            query={"AUTH": "", "EXCD": excd, "SYMB": us},
        )
        if status == 200 and str((payload or {}).get("rt_cd") or "0") in {"0", "0.0"}:
            out = (payload or {}).get("output") or {}
            px = kis_client.to_number(out.get("last"))
            if px > 0:
                return {
                    "ok": True,
                    "source": "kis",
                    "ticker": us,
                    "exchange": excd,
                    "currency": "USD",
                    "price": px,
                    "change_rate_pct": kis_client.to_number(out.get("rate")),
                    "change_amount": kis_client.to_number(out.get("diff")),
                    "prev_close": kis_client.to_number(out.get("base")),
                }
        last_err = kis_client.humanize_kis_error(status, payload)

    raise RuntimeError(last_err or f"해외 종목 {us} 시세를 조회하지 못했습니다.")


def sync_broker_accounts(
    broker: BrokerChoice = "all",
    user_id: str | None = None,
) -> dict[str, Any]:
    """Sync KIS and/or Toss holdings, cash, fills, and dividends into Supabase DB."""
    results: dict[str, Any] = {}
    errors: dict[str, str] = {}
    if broker in ("kis", "all"):
        try:
            results["kis"] = sync_kis.run_sync(user_id=user_id, require_creds=True)
        except Exception as exc:
            errors["kis"] = str(exc)
    if broker in ("toss", "all"):
        try:
            results["toss"] = sync_toss.run_sync(user_id=user_id)
        except Exception as exc:
            errors["toss"] = str(exc)

    return {
        "ok": bool(results) and not errors,
        "partial_ok": bool(results),
        "results": results,
        "errors": errors,
    }
