"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ClipboardList, Percent, RotateCcw, Undo2 } from "lucide-react";
import { RETURN_REASON_META, RETURN_SOURCE_META, RETURN_STATUS_META } from "@/lib/orders";
import { bucketize, getSeries, returnsByReason, riderTotals } from "@/lib/analytics/core";
import { analyticsApi, LIVE_POLL_MS, useAnalyticsProductsQuery, useDashboardSummaryQuery, type ProductPerformance } from "@/lib/api/analyticsApi";
import { useReturnsQuery } from "@/lib/api/returnsApi";
import { apiErrorMessage } from "@/lib/api/types";
import { useDebounced } from "@/lib/hooks/useDebounced";
import { formatDateTime } from "@/lib/inventory";
import { trendWindow } from "@/components/dashboard/SalesTrend";
import { Badge, SearchInput } from "@/components/ui";
import { CardState, ChartCard, HBarList, KpiCard, KpiSkeleton } from "../primitives";
import { TimeSeriesChart, labelRows } from "../charts";
import { DataTable, Column, useCsvExport, useServerTable } from "../DataTable";
import { SERIES } from "../theme";
import { num, pct, rangeLabel, taka, takaCompact } from "../format";
import { GranularityPills, MiniStatGrid, TabProps, fileStamp, reportState, useGranularity } from "./shared";
import { packUnitOf } from "@/components/orders/shared";
import { qtyText } from "@/lib/units";

const reasonLabel = (r: string) => RETURN_REASON_META[r as keyof typeof RETURN_REASON_META]?.label ?? r.replace(/_/g, " ").toLowerCase();

export function ReturnsTab({ history, range, cmp, report, canExport, compareLabel }: TabProps) {
  const s = cmp.period;
  const state = reportState(report);
  const rangeArgs = { from: range.from, to: range.to };
  const win = useMemo(() => trendWindow(range), [range]);
  const gran = useGranularity(win);

  const winPoints = useMemo(() => getSeries(win, history), [history, win]);
  const trend = useMemo(() => labelRows(bucketize(winPoints, gran.value), gran.value), [winPoints, gran.value]);
  const noReturns = winPoints.every((p) => !p.returnsValue && !p.returnsCount);
  const reasons = useMemo(() => returnsByReason(cmp.currentPoints), [cmp.currentPoints]);
  const riderNames = useMemo(() => Object.fromEntries(report.riders.map((r) => [r.id, r.name])), [report.riders]);
  const riders = useMemo(() => riderTotals(cmp.currentPoints).filter((r) => r.returnsValue > 0), [cmp.currentPoints]);

  const summaryQ = useDashboardSummaryQuery(undefined, { pollingInterval: LIVE_POLL_MS, skipPollingIfUnfocused: true });
  const open = summaryQ.data?.queues.openReturns;
  const recentQ = useReturnsQuery({ page: 1, limit: 8, sort: "createdAt", order: "desc" });
  const recent = recentQ.data?.items ?? [];

  const topReturnedQ = useAnalyticsProductsQuery({ ...rangeArgs, hasReturns: "true", page: 1, limit: 7, sort: "returnsValue", order: "desc" });

  /* ---- returns by product (server paged) ---- */
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const table = useServerTable({ key: "returnsValue", dir: "desc" }, { resetKey: [q, range.from, range.to], itemLabel: "products" });
  const filters = { ...rangeArgs, hasReturns: "true", q: q || undefined };
  const listQ = useAnalyticsProductsQuery({ ...filters, ...table.args });
  const [fetchAll] = analyticsApi.endpoints.analyticsProducts.useLazyQuery();
  const csv = useCsvExport();

  const columns: Column<ProductPerformance>[] = [
    { key: "name", label: "Product", value: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "category", label: "Category", value: (r) => r.category, hideOnMobile: true },
    { key: "returnsValue", label: "Returned value", align: "right", value: (r) => Math.round(r.returnsValue), render: (r) => taka(r.returnsValue) },
    {
      key: "returnRate",
      label: "Return rate",
      align: "right",
      value: (r) => Number(r.returnRate.toFixed(2)),
      render: (r) => <span className={r.returnRate > 3 ? "font-semibold text-rose-700" : undefined}>{pct(r.returnRate)}</span>,
    },
    { key: "revenue", label: "Net sales", align: "right", value: (r) => Math.round(r.revenue), render: (r) => taka(r.revenue), hideOnMobile: true },
  ];

  const exportAll = () =>
    csv.run(`returns_by_product_${fileStamp(range)}`, columns, async () => (await fetchAll({ ...filters, sort: table.sort.key, order: table.sort.dir }).unwrap()).items);

  return (
    <div className="space-y-6">
      <MiniStatGrid>
        {report.isLoading ? (
          <>
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
          </>
        ) : (
          <>
            <KpiCard label="Returned value" icon={RotateCcw} value={takaCompact(s.returnsValue)} delta={cmp.change("returnsValue")} upIsGood={false} compareLabel={compareLabel} />
            <KpiCard
              label="Return rate"
              icon={Percent}
              value={pct(s.returnRate, 2)}
              delta={cmp.change("returnRate")}
              upIsGood={false}
              compareLabel={compareLabel}
              hint="of gross sales"
            />
            <KpiCard label="Return cases" icon={Undo2} value={num(s.returnsCount)} delta={cmp.change("returnsCount")} upIsGood={false} compareLabel={compareLabel} />
            <KpiCard
              label="Open right now"
              icon={ClipboardList}
              value={open ? num(open.count) : "—"}
              hint={open ? `${taka(open.value)} in the pipeline` : "Loading…"}
              href="/returns"
            />
          </>
        )}
      </MiniStatGrid>

      <ChartCard
        title="Returned value"
        description={`Partial and failed deliveries plus customer RMAs · ${rangeLabel(win)}`}
        actions={<GranularityPills value={gran.value} options={gran.options} onChange={gran.set} />}
      >
        <CardState {...state} empty={noReturns} emptyText="No returns in this period" height={240}>
          <TimeSeriesChart
            data={trend}
            series={[{ key: "returnsValue", label: "Returned value", color: SERIES.returns, kind: "area" }]}
            height={240}
            label="Returned value over time"
            footer={(r) => `${pct(Number(r.returnRate ?? 0), 2)} of gross sales · ${num(Number(r.returnsCount ?? 0))} cases`}
          />
        </CardState>
      </ChartCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <ChartCard title="By reason" description="Share of returned value">
          <CardState {...state} rows={5}>
            <HBarList
              color={SERIES.returns}
              emptyText="No returns in this period"
              items={reasons.map((r) => ({
                id: r.reason,
                label: reasonLabel(r.reason),
                value: r.value,
                display: takaCompact(r.value),
                sub: pct(r.share, 0),
              }))}
            />
          </CardState>
        </ChartCard>
        <ChartCard title="By product" description="Top returned products">
          <CardState
            loading={topReturnedQ.isLoading}
            error={topReturnedQ.error ? apiErrorMessage(topReturnedQ.error, "Could not load products.") : null}
            onRetry={topReturnedQ.refetch}
            rows={5}
          >
            <HBarList
              color={SERIES.returns}
              emptyText="No returns in this period"
              items={(topReturnedQ.data?.items ?? []).map((p) => ({
                id: p.productId,
                label: p.name,
                value: p.returnsValue,
                display: takaCompact(p.returnsValue),
                sub: `${pct(p.returnRate)} rate`,
              }))}
            />
          </CardState>
        </ChartCard>
        <ChartCard title="By rider" description="Goods brought back from the door">
          <CardState {...state} rows={5}>
            <HBarList
              color={SERIES.returns}
              emptyText="No goods brought back in this period"
              items={riders.map((r) => ({
                id: r.riderId,
                label: riderNames[r.riderId] ?? "Rider",
                value: r.returnsValue,
                display: takaCompact(r.returnsValue),
                sub: `${num(r.partial)} partial · ${num(r.failed)} failed`,
              }))}
            />
          </CardState>
        </ChartCard>
      </div>

      <ChartCard
        title="Returns by product"
        description={rangeLabel(range)}
        actions={<SearchInput value={search} onChange={setSearch} placeholder="Search product or SKU" className="w-full sm:w-64" />}
      >
        <DataTable
          caption="Returned value and return rate by product"
          columns={columns}
          rows={listQ.data?.items ?? []}
          rowKey={(r) => r.productId}
          exportName={`returns_by_product_${fileStamp(range)}`}
          canExport={canExport}
          emptyText={q ? `No product matches "${q}"` : "No returns in this period"}
          server={table.mode(listQ.data?.meta.total, listQ.isFetching, { onExport: exportAll, exporting: csv.exporting })}
        />
        {listQ.error && <p className="mt-3 text-sm text-rose-700">{apiErrorMessage(listQ.error, "Could not load returns by product.")}</p>}
      </ChartCard>

      <ChartCard
        title="Latest return cases"
        description="Live records from the returns desk"
        footerLink={{ href: "/returns", label: "Open returns" }}
        bodyClassName="px-0 py-0 sm:px-0"
      >
        <CardState
          loading={recentQ.isLoading}
          error={recentQ.error ? apiErrorMessage(recentQ.error, "Could not load return cases.") : null}
          onRetry={recentQ.refetch}
          empty={!recent.length}
          emptyText="No return cases yet."
          rows={5}
        >
          <ul className="divide-y divide-slate-100">
            {recent.map((r) => (
              <li key={r.id}>
                <Link href={`/returns/${r.id}`} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 hover:bg-surface/70 sm:px-5">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-brand-primary">{r.returnNumber}</span>
                      {RETURN_SOURCE_META[r.source] && <Badge className={RETURN_SOURCE_META[r.source].badge}>{RETURN_SOURCE_META[r.source].label}</Badge>}
                      {RETURN_STATUS_META[r.status] && <Badge className={RETURN_STATUS_META[r.status].badge}>{RETURN_STATUS_META[r.status].label}</Badge>}
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-apptext-primary">{r.customerName}</span>
                    <span className="block text-xs text-apptext-secondary">
                      {formatDateTime(r.createdAt)}
                      {r.lines?.length ? ` · ${r.lines.map((l) => `${qtyText(l.quantity, packUnitOf(l))} ${l.productName}`).join(", ")}` : ""}
                    </span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums text-apptext-primary">{taka(r.totalValue)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </CardState>
      </ChartCard>
    </div>
  );
}
