"use client";

import { upsertTaxRecord } from "@/lib/actions/watchTax";
import { ActionForm, Field, Panel, inputClass } from "@/components/record/FormUI";
import { Card, MetricTile, MoneyAmount } from "@/components/ui";

type TaxRow = {
  tax_year: number;
  taxable_gain?: number | null;
  estimated_tax?: number | null;
  cum_capital_gain?: number | null;
  tax_threshold?: number | null;
  dividend_tax?: number | null;
} | null;

export function TaxForms({
  year,
  row,
}: {
  year: number;
  row: TaxRow;
}) {
  const cum = Number(row?.cum_capital_gain || 0);
  const threshold = Number(row?.tax_threshold ?? 2_500_000);
  const divTax = Number(row?.dividend_tax || 0);
  const taxable = Math.max(0, cum - threshold);
  const estimated = taxable * 0.22;

  const shownTaxable = row?.taxable_gain ?? taxable;
  const shownEstimated = row?.estimated_tax ?? estimated;
  const shownCum = row?.cum_capital_gain ?? cum;
  const shownThreshold = row?.tax_threshold ?? threshold;
  const shownDivTax = row?.dividend_tax ?? divTax;

  return (
    <div className="space-y-4">
      <Card padding="lg">
        <p className="text-xs font-bold text-muted">
          {year}년 예상 양도소득세 (22%)
        </p>
        <p className="mt-1.5 leading-tight">
          <MoneyAmount
            amount={shownEstimated}
            tone={shownEstimated > 0 ? "down" : "ink"}
            className="text-[28px]"
          />
        </p>
        <p className="mt-1 text-[11px] text-muted">
          공식: max(누적양도차익 − 기본공제, 0) × 0.22
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-3.5">
          <MetricTile
            label="과세대상 양도차익"
            value={<MoneyAmount amount={shownTaxable} className="text-sm" />}
          />
          <MetricTile
            label="누적 양도차익"
            value={<MoneyAmount amount={shownCum} className="text-sm" />}
          />
          <MetricTile
            label="기본공제"
            value={<MoneyAmount amount={shownThreshold} className="text-sm" />}
          />
          <MetricTile
            label="배당세"
            value={<MoneyAmount amount={shownDivTax} className="text-sm" />}
          />
        </div>
      </Card>

      <Panel title="세금 기록 저장">
        <p className="mb-3 text-xs text-muted">
          해외주식 양도소득세 추정(기본공제 · 22%). 같은 연도는 덮어씁니다.
        </p>
        <ActionForm action={upsertTaxRecord} submitLabel="저장">
          <Field label="세무연도">
            <input
              name="tax_year"
              type="number"
              min={2020}
              max={2100}
              defaultValue={year}
              required
              className={inputClass}
            />
          </Field>
          <Field label="누적 양도차익 (원)">
            <input
              name="cum_capital_gain"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              defaultValue={cum}
              required
              className={inputClass}
            />
          </Field>
          <Field label="기본공제 (원)">
            <input
              name="tax_threshold"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              defaultValue={threshold}
              required
              className={inputClass}
            />
          </Field>
          <Field label="배당세 (원)">
            <input
              name="dividend_tax"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              defaultValue={divTax}
              required
              className={inputClass}
            />
          </Field>
        </ActionForm>
      </Panel>
    </div>
  );
}
