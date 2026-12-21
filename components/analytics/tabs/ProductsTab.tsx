"use client";

import { FormSelect } from "@/components/ui/select";
import React, { useId, useMemo, useState } from "react";
import { bucketize, getSeries } from "@/lib/analytics/core";
import {
  analyticsApi,
  useAnalyticsProductDailyQuery,
  useAnalyticsProductsQuery,
  type ProductPerformance,
} from "@/lib/api/analyticsApi";
import { apiErrorMessage } from "@/lib/api/types";
import { useDebounced } from "@/lib/hooks/useDebounced";
import { trendWindow } from "@/components/dashboard/SalesTrend";
import {
  CategoryRevenue,
  TopProducts,
} from "@/components/dashboard/CategoryRevenue";
import { SearchInput, inputClass } from "@/components/ui";
import { cn } from "@/lib/utils";
import { CardState, ChartCard, HBarList } from "../primitives";
import { TimeSeriesChart, labelRows } from "../charts";
import { DataTable, Column, useCsvExport, useServerTable } from "../DataTable";
import { SERIES, categoryColor } from "../theme";
import { num, pct, rangeLabel, taka, takaCompact } from "../format";
import {
  GranularityPills,
  TabProps,
  fileStamp,
  reportState,
  useGranularity,
} from "./shared";

/** How many products the trend picker offers (best sellers first). */
const PICKER_SIZE = 50;

export function ProductsTab({
  history,
  range,
  cmp,
  report,
  canExport,
  showFinance,
}: TabProps) {
  const selectId = useId();
  const rangeArgs = { from: range.from, to: range.to };
  const state = reportState(report);

  /* ---- margin ranking (finance only) ---- */
  const marginQ = useAnalyticsProductsQuery(
    { ...rangeArgs, page: 1, limit: 10, sort: "margin", order: "desc" },
    { skip: !showFinance },
  );
  const marginItems = marginQ.data?.items ?? [];

  /* ---- product trend ---- */
  const pickerQ = useAnalyticsProductsQuery({
    ...rangeArgs,
    page: 1,
    limit: PICKER_SIZE,
    sort: "revenue",
    order: "desc",
  });
  const picker = pickerQ.data?.items ?? [];
  const [productId, setProductId] = useState("");
  const selected = picker.find((p) => p.productId === productId) ?? picker[0];

  const win = useMemo(() => trendWindow(range), [range]);
  const gran = useGranularity(win);
  const dailyQ = useAnalyticsProductDailyQuery(
    { id: selected?.productId ?? "", from: win.from, to: win.to },
    { skip: !selected },
  );
  const productRows = useMemo(() => {
    const buckets = labelRows(
      bucketize(getSeries(win, history), gran.value),
      gran.value,
    );
    const days = dailyQ.data ?? [];
    return buckets.map((r) => {
      let units = 0;
      let revenue = 0;
      for (const d of days) {
        if (d.date < r.from || d.date > r.to) continue;
        units += d.units;
        revenue += d.revenue;
      }
      return { ...r, units, productRevenue: revenue };
    });
  }, [history, win, gran.value, dailyQ.data]);

  /* ---- performance table (server paged) ---- */
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const table = useServerTable(
    { key: "revenue", dir: "desc" },
    { resetKey: [q, range.from, range.to], itemLabel: "products" },
  );
  const listQ = useAnalyticsProductsQuery({
    ...rangeArgs,
    ...table.args,
    q: q || undefined,
  });
  const [fetchAll] = analyticsApi.endpoints.analyticsProducts.useLazyQuery();
  const csv = useCsvExport();

  const columns: Column<ProductPerformance>[] = [
    {
      key: "name",
      label: "Product",
      value: (r) => r.name,
      render: (r) => (
        <span className="flex min-w-0 items-center gap-2">
          <span
            className="size-2 shrink-0 rounded-sm"
            style={{
              background: categoryColor(
                r.category,
                report.categories.indexOf(r.category),
              ),
            }}
            aria-hidden
          />
          <span className="truncate font-medium">{r.name}</span>
        </span>
      ),
    },
    {
      key: "category",
      label: "Category",
      value: (r) => r.category,
      hideOnMobile: true,
    },
    {
      key: "units",
      label: "Packs sold",
      align: "right",
      value: (r) => Math.round(r.units),
      render: (r) => num(r.units),
    },
    {
      key: "revenue",
      label: "Net sales",
      align: "right",
      value: (r) => Math.round(r.revenue),
      render: (r) => taka(r.revenue),
    },
    {
      key: "share",
      label: "Share",
      align: "right",
      value: (r) => Number(r.share.toFixed(1)),
      render: (r) => pct(r.share),
      hideOnMobile: true,
    },
    ...(showFinance
      ? ([
          {
            key: "grossProfit",
            label: "Gross profit",
            align: "right",
            value: (r) => Math.round(r.grossProfit),
            render: (r) => taka(r.grossProfit),
            hideOnMobile: true,
          },
          {
            key: "margin",
            label: "Margin",
            align: "right",
            value: (r) => Number(r.margin.toFixed(1)),
            render: (r) => pct(r.margin),
          },
        ] as Column<ProductPerformance>[])
      : []),
    {
      key: "returnsValue",
      label: "Returns",
      align: "right",
      value: (r) => Math.round(r.returnsValue),
      render: (r) => taka(r.returnsValue),
      hideOnMobile: true,
    },
    {
      key: "returnRate",
      label: "Return rate",
      align: "right",
      value: (r) => Number(r.returnRate.toFixed(2)),
      render: (r) => pct(r.returnRate),
    },
  ];

  const exportAll = () =>
    csv.run(
      `products_${fileStamp(range)}`,
      columns,
      async () =>
        (
          await fetchAll({
            ...rangeArgs,
            q: q || undefined,
            sort: table.sort.key,
            order: table.sort.dir,
          }).unwrap()
        ).items,
    );

  const categoryCard = (
    <CategoryRevenue
      points={cmp.currentPoints}
      previous={cmp.previousPoints}
      comparable={cmp.comparable}
      categories={report.categories}
      loading={state.loading}
      error={state.error}
      onRetry={state.onRetry}
    />
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <TopProducts range={rangeArgs} n={10} showMargin={showFinance} />
        {showFinance ? (
          <ChartCard
            title="Gross margin by product"
            description="Highest margin first; the bar shows margin %"
          >
            <CardState
              loading={marginQ.isLoading}
              error={
                marginQ.error
                  ? apiErrorMessage(marginQ.error, "Could not load margins.")
                  : null
              }
              onRetry={marginQ.refetch}
              rows={6}
            >
              <HBarList
                color={SERIES.profit}
                emptyText="No product sales in this period yet"
                max={Math.max(25, ...marginItems.map((p) => p.margin))}
                items={marginItems.map((p) => ({
                  id: p.productId,
                  label: p.name,
                  value: Math.max(0, p.margin),
                  display: pct(p.margin),
                  sub: takaCompact(p.grossProfit),
                }))}
              />
            </CardState>
          </ChartCard>
        ) : (
          categoryCard
        )}
      </div>

      <ChartCard
        title="Product trend"
        description={
          selected ? `${selected.name} · ${rangeLabel(win)}` : rangeLabel(win)
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {picker.length > 0 && (
              <>
                <label htmlFor={selectId} className="sr-only">
                  Product
                </label>
                <FormSelect
                  id={selectId}
                  value={selected?.productId ?? ""}
                  onChange={(e) => setProductId(e.target.value)}
                  className={cn(inputClass, "w-56 py-1.5")}
                >
                  {picker.map((p) => (
                    <option key={p.productId} value={p.productId}>
                      {p.name}
                    </option>
                  ))}
                </FormSelect>
              </>
            )}
            <GranularityPills
              value={gran.value}
              options={gran.options}
              onChange={gran.set}
            />
          </div>
        }
      >
        <CardState
          loading={pickerQ.isLoading || dailyQ.isLoading || state.loading}
          error={
            pickerQ.error || dailyQ.error
              ? apiErrorMessage(
                  pickerQ.error ?? dailyQ.error,
                  "Could not load the product trend.",
                )
              : null
          }
          onRetry={() => {
            pickerQ.refetch();
            if (selected) dailyQ.refetch();
          }}
          empty={!selected}
          emptyText="No product sales in this period yet"
          height={240}
        >
          <TimeSeriesChart
            data={productRows}
            series={[
              {
                key: "units",
                label: "Packs sold",
                color: SERIES.revenue,
                kind: "bar",
              },
            ]}
            height={240}
            label={`Packs sold of ${selected?.name ?? "product"}`}
            yFormat={(v) => num(v)}
            valueFormat={(v) => `${num(v)} packs`}
            footer={(r) => `Net sales ${taka(Number(r.productRevenue ?? 0))}`}
          />
        </CardState>
      </ChartCard>

      {showFinance && categoryCard}

      <ChartCard
        title="Product performance"
        description={`${rangeLabel(range)} · products with sales or returns`}
        actions={
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search product or SKU"
            className="w-full sm:w-64"
          />
        }
      >
        <DataTable
          caption="Product sales, margin and returns in the period"
          columns={columns}
          rows={listQ.data?.items ?? []}
          rowKey={(r) => r.productId}
          exportName={`products_${fileStamp(range)}`}
          canExport={canExport}
          emptyText={
            q ? `No product matches "${q}"` : "No product sales in this period"
          }
          server={table.mode(listQ.data?.meta.total, listQ.isFetching, {
            onExport: exportAll,
            exporting: csv.exporting,
          })}
        />
        {listQ.error && (
          <p className="mt-3 text-sm text-rose-700">
            {apiErrorMessage(listQ.error, "Could not load products.")}
          </p>
        )}
      </ChartCard>
    </div>
  );
}
