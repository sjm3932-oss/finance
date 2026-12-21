-- 0038_security_views_and_snapshots.sql
-- 1. Enforce security_invoker = true on all public views and revoke anon grants.
-- 2. Expose account_id & asset_name on v_total_realized_pnl (and include debt payment interest).
-- 3. Add missing market_index_snapshots.kospi column and wealth_alert_events table.
-- 4. Lock search_path on helper functions and revoke anon execute on compute_daily_snapshot.
-- 5. Restore per-holding holding_daily_snapshots upsert inside compute_daily_snapshot().

-- ---------------------------------------------------------------------------
-- 1. Views: security_invoker = true + revoke anon access
-- ---------------------------------------------------------------------------
alter view public.v_portfolio set (security_invoker = true);
alter view public.v_tax_calculation set (security_invoker = true);
alter view public.v_holding_snapshot_dates set (security_invoker = true);
alter view public.v_realized_pnl set (security_invoker = true);
alter view public.v_unrealized_pnl set (security_invoker = true);
alter view public.v_asset_flows set (security_invoker = true);
alter view public.v_debt_summary set (security_invoker = true);

-- Keep columns 1..8 identical in name/type/order and append account_id + asset_name.
create or replace view public.v_total_realized_pnl
with (security_invoker = true) as
select
  t.trade_date as event_date,
  'trade_realized'::text as pnl_kind,
  t.ticker as asset_ref,
  t.realized_pnl as pnl,
  coalesce(t.currency, 'KRW'::text) as currency,
  t.id as source_id,
  'trades'::text as source_table,
  t.created_by as user_id,
  t.account_id::text as account_id,
  t.ticker as asset_name
from public.trades t
where t.trade_type = 'sell'::text
  and t.realized_pnl is not null

union all

select
  d.pay_date as event_date,
  'dividend'::text as pnl_kind,
  d.ticker as asset_ref,
  d.amount as pnl,
  coalesce(d.currency, 'USD'::text) as currency,
  d.id as source_id,
  'dividends'::text as source_table,
  d.user_id,
  d.account_id::text as account_id,
  coalesce(nullif(d.name, ''), d.ticker) as asset_name
from public.dividends d
where d.amount is not null

union all

select
  c.flow_date as event_date,
  'interest_income'::text as pnl_kind,
  coalesce(c.category, '이자'::text) as asset_ref,
  c.amount as pnl,
  coalesce(c.currency, 'KRW'::text) as currency,
  c.id as source_id,
  'cash_flows'::text as source_table,
  c.user_id,
  c.account_id::text as account_id,
  coalesce(c.category, '이자'::text) as asset_name
from public.cash_flows c
where c.flow_type = 'income'::text
  and (
    c.category ilike '%이자%'
    or c.category ilike '%interest%'
  )

union all

select
  dt.tx_date as event_date,
  'interest_expense'::text as pnl_kind,
  dk.lender as asset_ref,
  -abs(coalesce(dt.interest_portion, dt.amount)) as pnl,
  'KRW'::text as currency,
  dt.id as source_id,
  'debt_transactions'::text as source_table,
  dt.user_id,
  dk.account_id::text as account_id,
  dk.lender as asset_name
from public.debt_transactions dt
join public.debts dk on dk.id = dt.debt_id
where dt.tx_type = 'interest'::text
   or (dt.tx_type = 'payment'::text and coalesce(dt.interest_portion, 0) > 0);

revoke all on public.v_portfolio from public, anon;
revoke all on public.v_tax_calculation from public, anon;
revoke all on public.v_holding_snapshot_dates from public, anon;
revoke all on public.v_realized_pnl from public, anon;
revoke all on public.v_unrealized_pnl from public, anon;
revoke all on public.v_total_realized_pnl from public, anon;
revoke all on public.v_asset_flows from public, anon;
revoke all on public.v_debt_summary from public, anon;

grant select on public.v_portfolio to authenticated, service_role;
grant select on public.v_tax_calculation to authenticated, service_role;
grant select on public.v_holding_snapshot_dates to authenticated, service_role;
grant select on public.v_realized_pnl to authenticated, service_role;
grant select on public.v_unrealized_pnl to authenticated, service_role;
grant select on public.v_total_realized_pnl to authenticated, service_role;
grant select on public.v_asset_flows to authenticated, service_role;
grant select on public.v_debt_summary to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Missing schema pieces from 0016 / 0017 on live DB
-- ---------------------------------------------------------------------------
alter table public.market_index_snapshots
  add column if not exists kospi numeric;

create table if not exists public.wealth_alert_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  alert_kind text not null
    check (alert_kind in ('nw_drop', 'debt_due', 'monthly_digest', 'stale_prices')),
  title text not null,
  body text,
  meta jsonb not null default '{}'::jsonb,
  acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_wealth_alerts_user
  on public.wealth_alert_events(user_id, acknowledged, created_at desc);

alter table public.wealth_alert_events enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'wealth_alert_events'
      and policyname = 'couple_all_wealth_alerts'
  ) then
    create policy couple_all_wealth_alerts on public.wealth_alert_events
      for all to authenticated
      using (public.is_couple_member())
      with check (
        public.is_couple_member()
        and user_id in (select id from public.users)
      );
  end if;
end $$;

revoke all on public.wealth_alert_events from public, anon;
grant select, insert, update, delete on public.wealth_alert_events to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Fix mutable search_path warnings on helper functions
-- ---------------------------------------------------------------------------
alter function public.touch_app_runtime_updated_at() set search_path = public;
alter function public.calendar_months_between(date, date) set search_path = public;
alter function public.deposit_eval_krw(text, numeric, numeric, numeric, numeric, date, date, date, date) set search_path = public;

-- ---------------------------------------------------------------------------
-- 4. Restore holding_daily_snapshots inside compute_daily_snapshot() & revoke anon
-- ---------------------------------------------------------------------------
create or replace function public.compute_daily_snapshot(
  p_date date default (timezone('Asia/Seoul', now()))::date
)
returns public.daily_snapshots
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invest numeric := 0;
  v_debt numeric := 0;
  v_cash numeric := 0;
  v_other numeric := 0;
  v_deposits numeric := 0;
  v_bank numeric := 0;
  v_net numeric := 0;
  v_cash_ratio numeric := 0;
  v_usdkrw numeric := 1;
  v_row public.daily_snapshots;
  v_date date := coalesce(p_date, (timezone('Asia/Seoul', now()))::date);
  v_gross numeric := 0;
begin
  select coalesce(
    (select price from public.market_prices where ticker = 'USDKRW' limit 1),
    1
  ) into v_usdkrw;

  -- Upsert per-holding daily snapshot (restored from 0008)
  insert into public.holding_daily_snapshots as hds (
    snapshot_date,
    account_id,
    ticker,
    name,
    quantity,
    avg_price,
    price,
    currency,
    market_value,
    market_value_krw,
    return_rate,
    usdkrw
  )
  select
    v_date,
    h.account_id,
    h.ticker,
    h.name,
    h.quantity,
    h.avg_price,
    coalesce(mp.price, nullif(h.avg_price, 0)),
    upper(coalesce(h.currency, mp.currency, a.currency, 'KRW')),
    case
      when coalesce(mp.price, nullif(h.avg_price, 0)) is null then null
      else h.quantity * coalesce(mp.price, nullif(h.avg_price, 0))
    end,
    case
      when coalesce(mp.price, nullif(h.avg_price, 0)) is null then null
      when upper(coalesce(h.currency, mp.currency, a.currency, 'KRW')) = 'USD'
        then h.quantity * coalesce(mp.price, nullif(h.avg_price, 0)) * v_usdkrw
      else h.quantity * coalesce(mp.price, nullif(h.avg_price, 0))
    end,
    case
      when coalesce(mp.price, nullif(h.avg_price, 0)) is null or nullif(h.avg_price, 0) is null then null
      else (coalesce(mp.price, h.avg_price) - h.avg_price) / h.avg_price * 100
    end,
    v_usdkrw
  from public.holdings h
  join public.accounts a on a.id = h.account_id
  left join public.market_prices mp on mp.ticker = h.ticker
  on conflict (snapshot_date, account_id, ticker) do update
  set
    name = excluded.name,
    quantity = excluded.quantity,
    avg_price = excluded.avg_price,
    price = excluded.price,
    currency = excluded.currency,
    market_value = excluded.market_value,
    market_value_krw = excluded.market_value_krw,
    return_rate = excluded.return_rate,
    usdkrw = excluded.usdkrw;

  select coalesce(sum(
    case
      when upper(coalesce(h.currency, mp.currency, a.currency, 'KRW')) = 'USD'
        then h.quantity * coalesce(mp.price, h.avg_price, 0) * v_usdkrw
      else h.quantity * coalesce(mp.price, h.avg_price, 0)
    end
  ), 0)
  into v_invest
  from public.holdings h
  join public.accounts a on a.id = h.account_id
  left join public.market_prices mp on mp.ticker = h.ticker
  where a.account_type = 'brokerage';

  select coalesce(sum(
    case
      when upper(coalesce(a.currency, 'KRW')) = 'USD' then coalesce(a.cash_balance, 0) * v_usdkrw
      else coalesce(a.cash_balance, 0)
    end
  ), 0)
  into v_cash
  from public.accounts a;

  select coalesce(sum(
    case
      when upper(coalesce(h.currency, mp.currency, a.currency, 'KRW')) = 'USD'
        then h.quantity * coalesce(mp.price, 1) * v_usdkrw
      else h.quantity * coalesce(mp.price, 1)
    end
  ), 0)
  into v_bank
  from public.holdings h
  join public.accounts a on a.id = h.account_id
  left join public.market_prices mp on mp.ticker = h.ticker
  where a.account_type = 'bank';

  v_cash := v_cash + coalesce(v_bank, 0);

  select coalesce(sum(
    public.deposit_eval_krw(
      deposit_kind, principal, current_value, monthly_amount,
      interest_rate, start_date, maturity_date, v_date, balance_as_of
    )
  ), 0)
  into v_deposits
  from public.deposits;

  select coalesce(sum(value_krw), 0)
  into v_other
  from public.other_assets
  where coalesce(asset_kind, '') is distinct from 'deposit';

  select coalesce(sum(principal), 0) into v_debt from public.debts;

  v_gross := v_invest + v_cash + v_deposits + v_other;
  v_net := v_gross - v_debt;
  if v_gross > 0 then
    v_cash_ratio := v_cash / v_gross;
  else
    v_cash_ratio := 0;
  end if;

  insert into public.daily_snapshots as ds (
    snapshot_date, net_assets, total_investment, total_debt, cash_ratio,
    total_cash, total_other, total_deposits
  ) values (
    v_date, v_net, v_invest, v_debt, v_cash_ratio, v_cash, v_other, v_deposits
  )
  on conflict (snapshot_date) do update
  set
    net_assets = excluded.net_assets,
    total_investment = excluded.total_investment,
    total_debt = excluded.total_debt,
    cash_ratio = excluded.cash_ratio,
    total_cash = excluded.total_cash,
    total_other = excluded.total_other,
    total_deposits = excluded.total_deposits
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.compute_daily_snapshot(date) from public, anon;
grant execute on function public.compute_daily_snapshot(date) to authenticated, service_role;
