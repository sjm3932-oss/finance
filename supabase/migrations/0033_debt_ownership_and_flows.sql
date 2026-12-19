-- 0033_debt_ownership_and_flows.sql
-- Ensure debts.ownership and debts.account_id exist on live DB,
-- and treat debt_transactions.tx_type = 'payment' as outflow in v_asset_flows.

alter table public.debts
  add column if not exists ownership text not null default 'mine';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'debts_ownership_check'
  ) then
    alter table public.debts
      add constraint debts_ownership_check
      check (ownership in ('joint', 'mine', 'spouse'));
  end if;
end $$;

comment on column public.debts.ownership is 'joint | mine | spouse';

alter table public.debts
  add column if not exists account_id uuid references public.accounts(id) on delete set null;

create index if not exists idx_debts_account_id on public.debts(account_id);

create or replace view public.v_asset_flows
with (security_invoker = true) as
select
  t.created_at as recorded_at,
  t.trade_date as event_date,
  'trade'::text as flow_kind,
  t.trade_type as flow_subtype,
  t.ticker as asset_ref,
  case when t.trade_type = 'buy' then - (t.price * t.quantity + coalesce(t.fee, 0))
       else (t.price * t.quantity - coalesce(t.fee, 0)) end as amount,
  coalesce(t.currency, 'KRW') as currency,
  t.realized_pnl,
  t.reason as memo,
  t.account_id::text as account_id,
  t.created_by as user_id,
  t.id as source_id,
  'trades'::text as source_table
from public.trades t

union all

select
  d.created_at,
  d.pay_date,
  'dividend',
  'dividend',
  d.ticker,
  d.amount,
  d.currency,
  null,
  d.memo,
  d.account_id::text,
  d.user_id,
  d.id,
  'dividends'
from public.dividends d

union all

select
  c.created_at,
  c.flow_date,
  'cash_flow',
  c.flow_type || ':' || c.category,
  c.category,
  case when c.flow_type = 'expense' then -c.amount else c.amount end,
  coalesce(c.currency, 'KRW'),
  null,
  c.memo,
  c.account_id::text,
  c.user_id,
  c.id,
  'cash_flows'
from public.cash_flows c

union all

select
  dt.created_at,
  dt.tx_date,
  'debt',
  dt.tx_type,
  dk.lender,
  case when dt.tx_type in ('increase', 'interest') then dt.amount
       when dt.tx_type in ('decrease', 'repayment', 'payment') then -dt.amount
       else dt.amount end,
  'KRW',
  null,
  dt.memo,
  dk.account_id::text,
  dt.user_id,
  dt.id,
  'debt_transactions'
from public.debt_transactions dt
join public.debts dk on dk.id = dt.debt_id;

grant select on public.v_asset_flows to authenticated;
