"use client";

import React, { useMemo, useState } from "react";
import { FilterPills } from "@/components/ui";
import { CardState, ChartCard } from "@/components/analytics/primitives";
import { TimeSeriesChart, labelRows, SeriesDef } from "@/components/analytics/charts";
import { SERIES } from "@/components/analytics/theme";
import { pct, rangeLabel } from "@/components/analytics/format";
import { DailyPoint, DateRange, bucketize, getSeries, isEmptyPeriod, rangeLength, trendWindow } from "@/lib/analytics/core";

export { trendWindow };

export function SalesTrend({
  history,
  range,
  showFinance,
  height = 280,
  loading,
  error,
  onRetry,
}: {
  history: DailyPoint[];
  range: DateRange;
  /** COGS and gross profit lines need the accounts permission. */
  showFinance: boolean;
  height?: number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const [gran, setGran] = useState<"day" | "week">("day");
  const win = useMemo(() => trendWindow(range), [range]);
  const widened = win.from !== range.from;
  const weeklyAllowed = rangeLength(win) >= 21;
  const granularity = weeklyAllowed ? gran : "day";

  const points = useMemo(() => getSeries(win, history), [win, history]);
  const data = useMemo(() => labelRows(bucketize(points, granularity), granularity), [points, granularity]);

  const series: SeriesDef[] = [
    { key: "revenue", label: "Net sales", color: SERIES.revenue, kind: "area" },
    ...(showFinance
      ? ([
          { key: "cogs", label: "COGS", color: SERIES.cogs, kind: "line" },
          { key: "grossProfit", label: "Gross profit", color: SERIES.profit, kind: "line" },
        ] as SeriesDef[])
      : []),
  ];

  return (
    <ChartCard
      title={showFinance ? "Sales and profit trend" : "Sales trend"}
      description={
        <>
          {rangeLabel(win)}
          {widened && <span className="text-apptext-muted"> · widened to 14 days for context</span>}
        </>
      }
      actions={
        <FilterPills
          label="Trend granularity"
          value={granularity}
          onChange={(v) => setGran(v)}
          options={[
            { id: "day", label: "Daily" },
            ...(weeklyAllowed ? [{ id: "week" as const, label: "Weekly" }] : []),
          ]}
        />
      }
      footerLink={{ href: "/analytics", label: "Open sales analytics" }}
    >
      <CardState loading={loading} error={error} onRetry={onRetry} empty={!points.length || isEmptyPeriod(points)} emptyText="No sales in this period yet" height={height}>
        <TimeSeriesChart
          data={data}
          series={series}
          height={height}
          label={`${showFinance ? "Net sales, COGS and gross profit" : "Net sales"} by ${granularity}, ${rangeLabel(win)}`}
          footer={showFinance ? (row) => `Gross margin ${pct(Number(row.margin ?? 0))} · ${Math.round(Number(row.orders ?? 0))} orders` : (row) => `${Math.round(Number(row.orders ?? 0))} orders`}
        />
      </CardState>
    </ChartCard>
  );
}
