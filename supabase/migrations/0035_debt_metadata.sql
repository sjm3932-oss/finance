-- 0035_debt_metadata.sql
-- Add structured metadata columns to public.debts (repayment_method, rate_type,
-- payment_day, monthly_payment, start_date, account_number), add composite index
-- for debt_transactions history, and add security-invoker v_debt_summary view so
-- lifetime aggregates are never truncated by row limits.

alter table public.debts
  add column if not exists repayment_method text not null default 'equal_payment',
  add column if not exists rate_type text not null default 'variable',
  add column if not exists payment_day smallint,
  add column if not exists monthly_payment numeric,
  add column if not exists start_date date,
  add column if not exists account_number text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'debts_repayment_method_check'
  ) then
    alter table public.debts
      add constraint debts_repayment_method_check
      check (repayment_method in ('equal_payment', 'equal_principal', 'bullet', 'other'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'debts_rate_type_check'
  ) then
    alter table public.debts
      add constraint debts_rate_type_check
      check (rate_type in ('fixed', 'variable'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'debts_payment_day_check'
  ) then
    alter table public.debts
      add constraint debts_payment_day_check
      check (payment_day is null or (payment_day between 1 and 31));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'debts_monthly_payment_check'
  ) then
    alter table public.debts
      add constraint debts_monthly_payment_check
      check (monthly_payment is null or monthly_payment >= 0);
  end if;
end $$;

comment on column public.debts.repayment_method is 'equal_payment(원리금균등) | equal_principal(원금균등) | bullet(만기일시) | other';
comment on column public.debts.rate_type is 'fixed(고정금리) | variable(변동금리)';
comment on column public.debts.payment_day is '매월 정기 납입일 (1~31)';
comment on column public.debts.monthly_payment is '원리금균등=월 고정 원리금, 원금균등=월 고정 원금';
comment on column public.debts.start_date is '대출 실행일';
comment on column public.debts.account_number is '대출 계좌번호';

create index if not exists idx_debt_transactions_debt_date
  on public.debt_transactions(debt_id, tx_date desc, created_at desc);

create or replace view public.v_debt_summary
with (security_invoker = true) as
select
  d.id as debt_id,
  count(dt.id)::int as tx_count,
  count(dt.id) filter (where dt.tx_type in ('payment', 'repayment', 'decrease'))::int as payment_count,
  coalesce(sum(dt.interest_portion), 0)::numeric as total_interest_paid,
  coalesce(
    sum(
      case
        when dt.tx_type = 'payment' then coalesce(dt.principal_portion, 0)
        when dt.tx_type in ('repayment', 'decrease') then coalesce(dt.principal_portion, dt.amount, 0)
        else 0
      end
    ),
    0
  )::numeric as total_principal_paid,
  coalesce(
    sum(
      case
        when dt.tx_type in ('payment', 'repayment', 'decrease') then coalesce(dt.amount, 0)
        else 0
      end
    ),
    0
  )::numeric as total_paid,
  max(dt.tx_date) as last_tx_date
from public.debts d
left join public.debt_transactions dt on dt.debt_id = d.id
group by d.id;

grant select on public.v_debt_summary to authenticated;
