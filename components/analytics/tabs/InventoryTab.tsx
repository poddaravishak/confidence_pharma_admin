"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Boxes, Clock, PackageX } from "lucide-react";
import { STOCK_STATUS_META, expiryText } from "@/lib/inventory";
import { bucketize, getSeries } from "@/lib/analytics/core";
import { analyticsApi, LIVE_POLL_MS, useInventoryReportQuery, useStockRegisterQuery, type StockRegisterRow } from "@/lib/api/analyticsApi";
import { apiErrorMessage } from "@/lib/api/types";
import { useDebounced } from "@/lib/hooks/useDebounced";
import { trendWindow } from "@/components/dashboard/SalesTrend";
import { EXPIRY_WINDOWS } from "@/components/dashboard/InventoryHealth";
import { Badge, FilterPills, SearchInput } from "@/components/ui";
import { CardState, ChartCard, HBarList, KpiCard, KpiSkeleton } from "../primitives";
import { TimeSeriesChart, labelRows } from "../charts";
import { DataTable, Column, useCsvExport, useServerTable } from "../DataTable";
import { SERIES, STATUS, categoryColor } from "../theme";
import { num, rangeLabel, stockText, taka, takaCompact } from "../format";
import { MiniStatGrid, TabProps, fileStamp, reportState } from "./shared";

type StatusFilter = "ALL" | StockRegisterRow["status"];

export function InventoryTab({ history, range, report, canExport }: TabProps) {
  const state = reportState(report);
  const win = useMemo(() => trendWindow(range), [range]);
  const trend = useMemo(() => labelRows(bucketize(getSeries(win, history), "day"), "day"), [history, win]);

  const invQ = useInventoryReportQuery(undefined, { pollingInterval: LIVE_POLL_MS, skipPollingIfUnfocused: true });
  const h = invQ.data;
  const invState = {
    loading: invQ.isLoading,
    error: invQ.error ? apiErrorMessage(invQ.error, "Could not load stock.") : null,
    onRetry: invQ.refetch,
  };
  const expiringValue = h ? EXPIRY_WINDOWS.reduce((n, w) => n + h.expiry[w.id].value, 0) : 0;
  const expiringBatches = h ? EXPIRY_WINDOWS.reduce((n, w) => n + h.expiry[w.id].batches, 0) : 0;

  /* ---- stock register (server paged) ---- */
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const q = useDebounced(search.trim());
  const table = useServerTable({ key: "value", dir: "desc" }, { resetKey: [q, status, range.from, range.to], itemLabel: "products" });
  const filters = { from: range.from, to: range.to, q: q || undefined, status: status === "ALL" ? undefined : status };
  const listQ = useStockRegisterQuery({ ...filters, ...table.args });
  const [fetchAll] = analyticsApi.endpoints.stockRegister.useLazyQuery();
  const csv = useCsvExport();

  const columns: Column<StockRegisterRow>[] = [
    { key: "name", label: "Product", value: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "category", label: "Category", value: (r) => r.category, hideOnMobile: true },
    { key: "sellable", label: "Sellable", align: "right", value: (r) => r.sellable, render: (r) => stockText(r.sellable, r) },
    { key: "value", label: "Value at cost", align: "right", value: (r) => Math.round(r.value), render: (r) => taka(r.value) },
    { key: "sold", label: "Packs sold", align: "right", value: (r) => Math.round(r.sold), render: (r) => num(r.sold), hideOnMobile: true },
    {
      key: "cover",
      label: "Days of cover",
      align: "right",
      value: (r) => r.daysOfCover ?? "",
      render: (r) => (r.daysOfCover === null ? "—" : num(r.daysOfCover)),
      hideOnMobile: true,
    },
    {
      key: "expiry",
      label: "Nearest expiry",
      align: "right",
      value: (r) => r.nearestExpiryDays ?? "",
      render: (r) => (r.nearestExpiryDays === null ? "—" : expiryText(r.nearestExpiryDays)),
      hideOnMobile: true,
    },
    {
      key: "status",
      label: "Status",
      value: (r) => STOCK_STATUS_META[r.status].label,
      render: (r) => <Badge className={STOCK_STATUS_META[r.status].badge}>{STOCK_STATUS_META[r.status].label}</Badge>,
    },
  ];

  const exportAll = () =>
    csv.run(`inventory_${fileStamp(range)}`, columns, async () => (await fetchAll({ ...filters, sort: table.sort.key, order: table.sort.dir }).unwrap()).items);

  return (
    <div className="space-y-6">
      <MiniStatGrid>
        {invQ.isLoading || !h ? (
          <>
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
          </>
        ) : (
          <>
            <KpiCard label="Stock value at cost" icon={Boxes} value={takaCompact(h.value)} hint={`${num(h.skus)} active products`} href="/inventory" />
            <KpiCard
              label="Low or out of stock"
              icon={AlertTriangle}
              value={num(h.lowCount + h.outCount)}
              hint={`${num(h.outCount)} out of stock`}
              href="/inventory/reorder"
            />
            <KpiCard label="Expiring in 90 days" icon={Clock} value={takaCompact(expiringValue)} hint={`${num(expiringBatches)} batches`} href="/inventory/batches" />
            <KpiCard
              label="Expired on shelf"
              icon={PackageX}
              value={takaCompact(h.expiredValue)}
              hint={h.expiredBatches ? `${num(h.expiredBatches)} batches need disposal` : "Nothing expired"}
              href="/inventory/batches?view=EXPIRED"
            />
          </>
        )}
      </MiniStatGrid>

      <ChartCard title="Stock value trend" description={`Closing stock at cost · ${rangeLabel(win)}`}>
        <CardState {...state} empty={!trend.some((r) => r.stockValue > 0)} emptyText="No stock recorded yet" height={240}>
          <TimeSeriesChart
            data={trend}
            series={[{ key: "stockValue", label: "Stock value", color: SERIES.cogs, kind: "area" }]}
            height={240}
            label="Stock value at cost over time"
            includeZero={false}
          />
        </CardState>
      </ChartCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard title="Stock value by category" description="At weighted-average cost">
          <CardState {...invState} rows={5}>
            <HBarList
              ranked={false}
              emptyText="No stock on hand"
              items={(h?.byCategory ?? [])
                .filter((c) => c.value > 0)
                .map((c, i) => ({
                  id: c.category,
                  label: c.category,
                  value: c.value,
                  display: takaCompact(c.value),
                  color: categoryColor(c.category, i),
                  sub: `${((c.value / Math.max(1, h?.value ?? 1)) * 100).toFixed(0)}%`,
                }))}
            />
          </CardState>
        </ChartCard>
        <ChartCard title="Expiry exposure" description="Sellable stock by time to expiry">
          <CardState {...invState} rows={4}>
            <HBarList
              ranked={false}
              emptyText="Nothing expires in the next 90 days"
              items={
                h
                  ? [
                      ...EXPIRY_WINDOWS.map((w) => ({
                        id: w.id,
                        label: w.label,
                        value: h.expiry[w.id].value,
                        display: takaCompact(h.expiry[w.id].value),
                        color: w.id === "UNDER_30" ? STATUS.critical : STATUS.warning,
                        sub: `${num(h.expiry[w.id].batches)} batches`,
                      })),
                      {
                        id: "EXPIRED",
                        label: "Already expired",
                        value: h.expiredValue,
                        display: takaCompact(h.expiredValue),
                        color: STATUS.critical,
                        sub: "write off",
                      },
                    ]
                  : []
              }
            />
          </CardState>
        </ChartCard>
      </div>

      <ChartCard
        title="Stock register"
        description="Live stock with packs sold in the selected period"
        actions={<SearchInput value={search} onChange={setSearch} placeholder="Search product or SKU" className="w-full sm:w-64" />}
      >
        <div className="mb-3">
          <FilterPills<StatusFilter>
            label="Stock status"
            value={status}
            onChange={setStatus}
            options={[
              { id: "ALL", label: "All" },
              { id: "OUT_OF_STOCK", label: "Out of stock", count: h?.outCount },
              { id: "LOW_STOCK", label: "Low stock", count: h?.lowCount },
              { id: "IN_STOCK", label: "In stock" },
            ]}
          />
        </div>
        <DataTable
          caption="Stock, value, cover and expiry by product"
          columns={columns}
          rows={listQ.data?.items ?? []}
          rowKey={(r) => r.productId}
          exportName={`inventory_${fileStamp(range)}`}
          canExport={canExport}
          emptyText={q ? `No product matches "${q}"` : "No products to show"}
          server={table.mode(listQ.data?.meta.total, listQ.isFetching, { onExport: exportAll, exporting: csv.exporting })}
        />
        {listQ.error && <p className="mt-3 text-sm text-rose-700">{apiErrorMessage(listQ.error, "Could not load the stock register.")}</p>}
      </ChartCard>
    </div>
  );
}
