-- 0037_calendar_schedules.sql
-- Custom recurring / one-off household financial schedules (e.g. 재산세 7·9월,
-- 양도세 신고 5월, 자동차보험 갱신, 주담대 금리 갱신 등).

create table if not exists public.calendar_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null,
  schedule_kind text not null default 'tax'
    check (schedule_kind in ('tax', 'insurance', 'real_estate', 'income', 'other')),
  direction text not null default 'outflow'
    check (direction in ('inflow', 'outflow', 'info')),
  amount_krw numeric not null default 0 check (amount_krw >= 0),
  recurrence text not null default 'yearly'
    check (recurrence in ('once', 'monthly', 'yearly')),
  event_date date not null,
  ownership text not null default 'joint'
    check (ownership in ('joint', 'mine', 'spouse')),
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.calendar_schedules is
  '직접 등록하는 세금·보험·부동산 등 단발/반복 금융 일정';

create index if not exists idx_calendar_schedules_user
  on public.calendar_schedules(user_id);
create index if not exists idx_calendar_schedules_date
  on public.calendar_schedules(event_date);

alter table public.calendar_schedules enable row level security;

drop policy if exists couple_all_calendar_schedules on public.calendar_schedules;
create policy couple_all_calendar_schedules on public.calendar_schedules
  for all to authenticated
  using (public.is_couple_member())
  with check (
    public.is_couple_member()
    and user_id in (select id from public.users)
  );

grant select, insert, update, delete on public.calendar_schedules to authenticated;
grant select, insert, update, delete on public.calendar_schedules to service_role;
