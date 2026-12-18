# Edge Functions: OCR + Wealth Chat

Gemini calls run **inside Supabase Edge Functions**, not on Vercel.
Next.js only uploads files / shows UI and invokes Functions with the user JWT.

## Functions

| Name | Path | Role |
|------|------|------|
| `ocr-parse` | `supabase/functions/ocr-parse` | Storage image → Gemini Vision → `ocr_staging` |
| `wealth-chat` | `supabase/functions/wealth-chat` | Wealth context + MCP broker tools + Gemini → `ai_chat_logs` |
| `toss-sync` | `supabase/functions/toss-sync` | Toss Open API holdings/trades → MCP or queue |
| `kis-sync` | `supabase/functions/kis-sync` | KIS (한투) keys in DB → MCP or Edge REST |
| Shared | `supabase/functions/_shared/gemini.ts` | CORS, auth, Gemini REST helpers |
| Shared | `supabase/functions/_shared/mcp.ts` | Streamable HTTP MCP client (`BROKER_MCP_URL`) |

## Deploy (cloud only — no laptop)

1. Create a token at https://supabase.com/dashboard/account/tokens
2. Put it in Cursor environment secrets as `SUPABASE_ACCESS_TOKEN`, **or** GitHub repo Actions secret with the same name
3. Cloud Agent can then run `supabase functions deploy toss-sync --project-ref lsqkixysysfhywipmrky` (and `kis-sync`)
4. Or GitHub Actions: workflow `Deploy Edge Functions` (`.github/workflows/deploy-functions.yml`)

`TOSS_CLIENT_ID` / `TOSS_CLIENT_SECRET` are Edge Function secrets (already in the project). They are not a substitute for deploying the function code.
Optional MCP bridge secrets: `BROKER_MCP_URL` (e.g. `https://.../mcp`), `BROKER_MCP_TOKEN`. When set, `wealth-chat`, `kis-sync`, and `toss-sync` call the unified Python MCP server (`mcp_server/`) on the static-IP VM; when unset, they fall back to the existing Edge/queue path.

Platform already injects `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

## API contracts

### `POST /functions/v1/ocr-parse`
Auth: user Bearer JWT

```json
{
  "image_path": "{user_id}/{stamp}_{uuid}_{filename}",
  "account_id": "uuid|null",
  "doc_type": "auto|holdings|trades|dividends|debt",
  "mime_type": "image/png"
}
```

Response: `{ ok, staging_id, status, image_url, parsed_json, error_msg }`

### `POST /functions/v1/wealth-chat`
Auth: user Bearer JWT

```json
{
  "message": "우리 순자산이 얼마야?",
  "history": [{ "role": "user|model", "content": "..." }],
  "light": false
}
```

- `light: true` or non-empty `history` → skip live Yahoo/news/search; DB cache only (faster follow-ups).
- Model returns short reply + `FOLLOWUPS:` block; API exposes `followups[]`.

Response: `{ ok, reply, followups, sources, meta }`

### `POST /functions/v1/toss-sync`
Auth: user Bearer JWT  
Secrets: `TOSS_CLIENT_ID`, `TOSS_CLIENT_SECRET`

```json
{}
```

Response: `{ ok, queued, job_id }` — Edge only enqueues. A static-IP cloud
worker (`scripts/toss_sync_worker.py`) calls Toss Open API. See
`infra/toss-sync/cloud-init.sh`.

### `POST /functions/v1/kis-sync`
Auth: user Bearer JWT

앱에서 앱키를 저장하고, Edge Function이 한투 REST를 직접 호출합니다. SSH / Cloud Shell / 워커 env는 필요 없습니다.

```json
{ "probe": true }
{ "save": true, "app_key": "...", "app_secret": "...", "accounts": "12345678-01,12345678-21", "env": "real" }
{}
{ "job_id": "uuid" }
```

- `save` — `kis_api_settings` (id=1)에 저장. 시크릿은 RLS로 클라이언트에 노출되지 않습니다.
- `{}` — 한투 API를 이 함수에서 실행 (lookback ~90일). 응답 `{ ok, ran, accounts }`.
- Worker / GitHub Actions `sync_kis.py` 는 같은 테이블을 fallback으로 읽습니다.

## Next.js routes

| Route | Purpose |
|-------|---------|
| `/ocr` | Upload → Storage → `ocr-parse` |
| `/ocr/review` | Edit JSON · approve/reject (DB trigger commits) |
| `/chat` | Conversational UI → `wealth-chat` |

## Security notes

- **Never** put `GEMINI_API_KEY` in Vercel env for these features.
- OCR paths must start with `{auth.uid()}/`.
- Approve still uses RLS user client; `commit_ocr_staging` trigger does the writes.
- Edge handlers use `requireCoupleUser` (JWT + `email_is_allowed` / `allowed_emails`).
  Empty `allowed_emails` denies everyone (migration `0018_tighten_email_allowlist.sql`).
- Chat context still uses the service role after the allow-list gate.
