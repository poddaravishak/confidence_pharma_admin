"use client";

import React from "react";
import { AGING_BUCKETS } from "@/lib/analytics/core";
import { useAnalyticsCustomersQuery, useDuesAgingQuery, type RangeArgs } from "@/lib/api/analyticsApi";
import { apiErrorMessage } from "@/lib/api/types";
import { CardState, ChartCard, ChartLegend, HBarList, SegmentedBar } from "@/components/analytics/primitives";
import { AGING_COLORS } from "@/components/analytics/theme";
import { num, pct, taka, takaCompact } from "@/components/analytics/format";

/** Customers with the highest net sales in the range. */
export function TopCustomers({ range, n = 6 }: { range: RangeArgs; n?: number }) {
  const q = useAnalyticsCustomersQuery({ from: range.from, to: range.to, page: 1, limit: n, sort: "revenue", order: "desc", active: "true" });
  const rows = q.data?.items ?? [];
  return (
    <ChartCard title="Top customers" description="Accounts ranked by net sales" footerLink={{ href: "/analytics?tab=customers", label: "Customer analytics" }}>
      <CardState loading={q.isLoading} rows={5} error={q.error ? apiErrorMessage(q.error, "Could not load customers.") : null} onRetry={q.refetch}>
        <HBarList
          items={rows.map((c) => ({
            id: c.id,
            label: c.name,
            value: c.revenue,
            display: takaCompact(c.revenue),
            href: `/accounts/receivables/${c.id}`,
            sub: `${num(c.orders)} orders · ${pct(c.share, 1)}`,
          }))}
          emptyText="No customer sales in this period yet"
        />
      </CardState>
    </ChartCard>
  );
}

const agingParts = (values: Record<string, number>) =>
  AGING_BUCKETS.map((b, i) => ({ id: b.id, label: b.label, value: values[b.id] ?? 0, color: AGING_COLORS[i] }));

/** Customer dues aging from the server: the whole book as one tall bar, then each account as a thin bar. */
export function DuesAging({ limit = 6 }: { limit?: number }) {
  const q = useDuesAgingQuery({ limit });
  const data = q.data;
  const totals = AGING_BUCKETS.map((b) => ({ ...b, value: data?.totals[b.id] ?? 0 }));
  const total = data?.total ?? 0;
  const overdue = totals.slice(1).reduce((n, t) => n + t.value, 0);

  return (
    <ChartCard
      title="Customer dues aging"
      description={q.isLoading ? "Loading dues…" : `${taka(total)} outstanding · ${total ? pct((overdue / total) * 100, 0) : "0%"} older than 30 days`}
      footerLink={{ href: "/accounts/receivables", label: "Customer ledgers" }}
    >
      <CardState
        loading={q.isLoading}
        rows={5}
        error={q.error ? apiErrorMessage(q.error, "Could not load dues.") : null}
        onRetry={q.refetch}
        empty={!data?.rows.length}
        emptyText="No outstanding customer dues"
      >
        <ChartLegend className="mb-2.5" items={totals.map((t, i) => ({ label: t.label, color: AGING_COLORS[i], value: takaCompact(t.value) }))} />
        <SegmentedBar tall label="All customer dues by age" formatValue={taka} parts={agingParts(Object.fromEntries(totals.map((t) => [t.id, t.value])))} />
        <ul className="mt-4 space-y-3">
          {data?.rows.map((r) => (
            <li key={r.customerId}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-apptext-primary">{r.customerName}</span>
                <span className="shrink-0 font-semibold tabular-nums text-apptext-primary">{taka(r.total)}</span>
              </div>
              <div className="mt-1">
                <SegmentedBar label={`${r.customerName} dues by age`} formatValue={taka} parts={agingParts(r as unknown as Record<string, number>)} />
              </div>
            </li>
          ))}
        </ul>
      </CardState>
    </ChartCard>
  );
}
