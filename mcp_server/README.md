# 부자뚱 Broker MCP Server (`broker_mcp`)

한국투자증권(KIS)과 토스증권 Open API를 하나의 **MCP(Model Context Protocol)** 서버로 노출합니다.
기존 `scripts/kis_client.py`, `scripts/sync_kis.py`, `scripts/toss_client.py`, `scripts/sync_toss.py`의 매핑·토큰 캐시·DB 적재 로직을 그대로 재사용하며, **조회·동기화 전용(주문 없음)** 으로 동작합니다.

## 제공 도구 (MCP Tools)

| Tool | 설명 |
|---|---|
| `broker_status` | 한투/토스 키 설정, 현재 공인 IP, 워커/최근 동기화 상태 확인 |
| `get_holdings` | 한투(`01` 위탁 / `21` ISA / `22` 개인연금 / `29` 퇴직연금) 및 토스 실시간 보유종목·예수금 조회 |
| `get_recent_trades` | 한투·토스 최근 체결내역 실시간 조회 (`lookback_days`: 1~365) |
| `get_dividends` | 한투 국내·해외 배당 입금 내역 조회 |
| `get_stock_quote` | 한투 Open API 기준 국내(6자리)/미국 종목 실시간 현재가 조회 |
| `sync_broker_accounts` | 실시간 데이터를 Supabase DB(`accounts`, `holdings`, `trades`, `dividends`, `market_prices`)에 동기화 |

---

## 1. 로컬 실행 (`stdio` — Antigravity / Claude Desktop / Cursor)

```bash
pip install -r mcp_server/requirements.txt
python3 -m mcp_server --transport stdio
```

`.mcp.json.example`을 참고해 클라이언트에 등록하세요.

---

## 2. 원격 서버 실행 (`streamable-http` — Oracle Cloud 고정 IP VM)

토스증권 Open API는 **허용 IP 화이트리스트**가 필요하므로, 기존에 토스 워커가 돌아가는 Oracle Cloud 고정 IP VM에서 함께 실행하는 것을 권장합니다.

### VM 업데이트 및 서비스 시작

```bash
cd /opt/toss-sync/repo
git fetch origin && git checkout feat/broker-mcp && git pull
.venv/bin/pip install -r mcp_server/requirements.txt
```

`/opt/toss-sync/env`에 아래 2줄을 추가합니다 (`openssl rand -hex 32` 등으로 토큰 생성):

```env
MCP_AUTH_TOKEN=<랜덤_비밀_토큰>
MCP_PORT=8765
```

Docker Compose로 실행할 경우:

```bash
docker compose -f infra/toss-sync/docker-compose.yml up -d --build
```

또는 systemd(`infra/toss-sync/oracle-cloud-init.sh` 기준):

```bash
sudo systemctl enable --now broker-mcp
```

헬스체크:

```bash
curl -sS http://127.0.0.1:8765/health
```

> 외부에서 접근하려면 Oracle Cloud 보안 목록(Security List) 및 UFW에서 443(HTTPS, `infra/toss-sync/Caddyfile.example` 참고) 또는 8765 포트를 열어야 합니다.

---

## 3. Supabase Edge Functions 연결 (`자산 챗` + `지금 동기화`)

Supabase 프로젝트 시크릿에 아래 2개를 등록하고 Edge Functions를 재배포하면 자동으로 MCP 모드가 활성화됩니다.  
*(시크릿이 비어 있으면 기존 Edge / 워커 큐 방식이 그대로 폴백으로 동작합니다.)*

```bash
supabase secrets set \
  BROKER_MCP_URL="https://<your-mcp-domain-or-host>/mcp" \
  BROKER_MCP_TOKEN="<MCP_AUTH_TOKEN과_동일한_값>" \
  --project-ref lsqkixysysfhywipmrky

supabase functions deploy wealth-chat kis-sync toss-sync --project-ref lsqkixysysfhywipmrky
```
