-- 0039_ai_chat_sessions.sql
-- Adds optional session grouping and structured turn metadata (sources, followups,
-- proposed records, deep links, off_topic flag) to ai_chat_logs.

alter table public.ai_chat_logs
  add column if not exists session_id text,
  add column if not exists meta jsonb not null default '{}'::jsonb;

create index if not exists idx_ai_chat_logs_session_created
  on public.ai_chat_logs(session_id, created_at desc);

comment on column public.ai_chat_logs.session_id is
  '대화 세션 ID (새 대화 시작 시 새 UUID 발급)';
comment on column public.ai_chat_logs.meta is
  '응답 부가 메타데이터 (sources, followups, proposed_records, deep_links, off_topic 등)';
