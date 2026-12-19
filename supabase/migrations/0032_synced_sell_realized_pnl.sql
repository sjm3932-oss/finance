-- 0032_synced_sell_realized_pnl.sql
-- Compute realized_pnl for broker-synced sell trades (adjust_holdings = false)
-- without modifying snapshot-authoritative holdings, and backfill existing sells.

create index if not exists idx_trades_account_ticker_date
  on public.trades (account_id, ticker, trade_date);

create or replace function public.estimate_sell_cost_basis(
  p_account_id uuid,
  p_ticker text,
  p_trade_date date,
  p_qty numeric,
  p_exclude_id uuid default null
)
returns numeric
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  r record;
  v_qty numeric := 0;
  v_avg numeric := 0;
  v_holding_avg numeric;
  v_prior_buy_avg numeric;
  v_any_buy_avg numeric;
begin
  -- Walk prior trades chronologically to compute moving-average cost basis.
  -- Same-day buys precede sells so intraday buy -> sell receives the buy basis.
  for r in
    select trade_type, price, quantity
    from public.trades
    where account_id = p_account_id
      and ticker = p_ticker
      and trade_date <= p_trade_date
      and (p_exclude_id is null or id <> p_exclude_id)
    order by
      trade_date asc,
      case when trade_type = 'buy' then 0 else 1 end asc,
      created_at asc,
      id asc
  loop
    if r.trade_type = 'buy' then
      if (v_qty + r.quantity) > 0 then
        v_avg := (v_qty * v_avg + r.quantity * r.price) / (v_qty + r.quantity);
      end if;
      v_qty := v_qty + r.quantity;
    elsif r.trade_type = 'sell' then
      v_qty := greatest(0, v_qty - r.quantity);
      if v_qty = 0 then
        v_avg := 0;
      end if;
    end if;
  end loop;

  -- 1) Recorded buy history covers this sell quantity -> moving average is exact.
  if v_qty >= (coalesce(p_qty, 0) - 0.000001) and v_avg > 0 then
    return v_avg;
  end if;

  -- 2) Partial buy history (pre-sync holdings): broker's current holdings.avg_price is authoritative.
  select h.avg_price into v_holding_avg
  from public.holdings h
  where h.account_id = p_account_id
    and h.ticker = p_ticker
  limit 1;

  if v_holding_avg is not null and v_holding_avg > 0 then
    return v_holding_avg;
  end if;

  -- 3) Fully sold out with partial buy history: prefer prior buys, then all recorded buys.
  if v_avg > 0 then
    return v_avg;
  end if;

  select sum(price * quantity) / nullif(sum(quantity), 0)
  into v_prior_buy_avg
  from public.trades
  where account_id = p_account_id
    and ticker = p_ticker
    and trade_type = 'buy'
    and trade_date <= p_trade_date
    and (p_exclude_id is null or id <> p_exclude_id);

  if v_prior_buy_avg is not null and v_prior_buy_avg > 0 then
    return v_prior_buy_avg;
  end if;

  select sum(price * quantity) / nullif(sum(quantity), 0)
  into v_any_buy_avg
  from public.trades
  where account_id = p_account_id
    and ticker = p_ticker
    and trade_type = 'buy'
    and (p_exclude_id is null or id <> p_exclude_id);

  if v_any_buy_avg is not null and v_any_buy_avg > 0 then
    return v_any_buy_avg;
  end if;

  return null;
end;
$$;

create or replace function public.apply_trade_to_holdings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  h public.holdings%rowtype;
  new_qty numeric;
  new_avg numeric;
  pnl numeric;
  v_basis numeric;
begin
  if tg_op <> 'INSERT' then
    return new;
  end if;

  if coalesce(new.adjust_holdings, true) is not true then
    if new.trade_type = 'sell' and new.realized_pnl is null then
      v_basis := public.estimate_sell_cost_basis(
        new.account_id,
        new.ticker,
        new.trade_date,
        new.quantity,
        new.id
      );
      if v_basis is not null then
        new.realized_pnl := round(
          ((new.price - v_basis) * new.quantity - coalesce(new.fee, 0))::numeric,
          4
        );
      end if;
    end if;
    return new;
  end if;

  select * into h
  from public.holdings
  where account_id = new.account_id and ticker = new.ticker
  for update;

  if new.trade_type = 'buy' then
    if not found then
      insert into public.holdings (account_id, ticker, name, quantity, avg_price, currency, updated_at)
      values (new.account_id, new.ticker, new.ticker, new.quantity, new.price, coalesce(new.currency, 'KRW'), now());
    else
      new_qty := h.quantity + new.quantity;
      if new_qty > 0 then
        new_avg := (h.quantity * h.avg_price + new.quantity * new.price) / new_qty;
      else
        new_avg := new.price;
      end if;
      update public.holdings
        set quantity = new_qty,
            avg_price = new_avg,
            currency = coalesce(new.currency, h.currency),
            updated_at = now()
        where id = h.id;
    end if;
    new.realized_pnl := coalesce(new.realized_pnl, 0);

  elsif new.trade_type = 'sell' then
    if not found then
      raise exception 'Cannot sell %: no holding in account', new.ticker;
    end if;
    if h.quantity < new.quantity then
      raise exception 'Cannot sell %: qty % > holding %', new.ticker, new.quantity, h.quantity;
    end if;
    pnl := (new.price - h.avg_price) * new.quantity - coalesce(new.fee, 0);
    new.realized_pnl := pnl;
    new_qty := h.quantity - new.quantity;
    if new_qty = 0 then
      delete from public.holdings where id = h.id;
    else
      update public.holdings
        set quantity = new_qty,
            updated_at = now()
        where id = h.id;
    end if;
  end if;

  return new;
end;
$$;

-- Backfill existing synced sell trades whose realized_pnl is still NULL.
do $$
declare
  r record;
  v_basis numeric;
begin
  for r in
    select id, account_id, ticker, trade_date, price, quantity, fee
    from public.trades
    where trade_type = 'sell'
      and realized_pnl is null
    order by trade_date asc, created_at asc, id asc
  loop
    v_basis := public.estimate_sell_cost_basis(
      r.account_id,
      r.ticker,
      r.trade_date,
      r.quantity,
      r.id
    );
    if v_basis is not null then
      update public.trades
      set realized_pnl = round(
        ((r.price - v_basis) * r.quantity - coalesce(r.fee, 0))::numeric,
        4
      )
      where id = r.id;
    end if;
  end loop;
end;
$$;
