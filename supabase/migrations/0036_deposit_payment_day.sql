-- 0036_deposit_payment_day.sql
-- Add optional monthly payment_day (1~31) to public.deposits for installment/subscription
-- calendar scheduling. When null, the calendar falls back to start_date's day-of-month.

alter table public.deposits
  add column if not exists payment_day smallint;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'deposits_payment_day_check'
  ) then
    alter table public.deposits
      add constraint deposits_payment_day_check
      check (payment_day is null or (payment_day between 1 and 31));
  end if;
end $$;

comment on column public.deposits.payment_day is
  '매월 정기 납입일 (1~31, 적금·청약용. 미지정 시 start_date 일자 기준)';
