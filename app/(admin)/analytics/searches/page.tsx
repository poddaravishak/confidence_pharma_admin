"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, PackagePlus, Search, SearchX, Tags } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { analyticsApi, useSearchTermsQuery, type SearchTerm } from "@/lib/api/analyticsApi";
import { apiErrorMessage } from "@/lib/api/types";
import { useDebounced } from "@/lib/hooks/useDebounced";
import { Badge, FilterPills, PageHeader, SearchInput, btn } from "@/components/ui";
import { DateRangePicker } from "@/components/dashboard/DateRangePicker";
import { ChartCard, KpiCard, KpiSkeleton } from "@/components/analytics/primitives";
import { DataTable, Column, useCsvExport, useServerTable } from "@/components/analytics/DataTable";
import { useReportRange } from "@/components/analytics/useReport";
import { num, pct, rangeLabel } from "@/components/analytics/format";
import { MiniStatGrid, fileStamp } from "@/components/analytics/tabs/shared";
import { formatDateTime } from "@/lib/inventory";

type View = "zero" | "found" | "all";

const URGENCY: Record<SearchTerm["demandUrgency"], { label: string; badge: string }> = {
  HIGH: { label: "High demand", badge: "border-rose-200 bg-rose-50 text-rose-700" },
  MEDIUM: { label: "Medium", badge: "border-amber-200 bg-amber-50 text-amber-800" },
  LOW: { label: "Low", badge: "border-slate-200 bg-slate-50 text-slate-600" },
};

/** What customers searched for in the app, from the search logs. Zero-result terms are products to source. */
export default function SearchAnalyticsPage() {
  const { can } = useAppStore();
  const canAddProduct = can("catalog", "create");
  const canExport = can("analytics", "export");
  const [range, setRange] = useReportRange("30d");
  const [view, setView] = useState<View>("zero");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());

  const table = useServerTable({ key: "searches", dir: "desc" }, { resetKey: [q, view, range.from, range.to], itemLabel: "search terms" });
  const filters = {
    from: range.from,
    to: range.to,
    q: q || undefined,
    zero: view === "zero" ? ("true" as const) : view === "found" ? ("false" as const) : undefined,
  };
  const listQ = useSearchTermsQuery({ ...filters, ...table.args });
  const [fetchAll] = analyticsApi.endpoints.searchTerms.useLazyQuery();
  const csv = useCsvExport();
  const meta = listQ.data?.meta;

  const totalSearches = Number(meta?.totalSearches ?? 0);
  const zeroSearches = Number(meta?.zeroSearches ?? 0);

  const columns: Column<SearchTerm>[] = [
    { key: "query", label: "What they searched", value: (r) => r.query, render: (r) => <span className="font-medium">{r.query}</span> },
    { key: "searches", label: "Times searched", align: "right", value: (r) => r.searchCount, render: (r) => num(r.searchCount) },
    {
      key: "results",
      label: "Products found",
      align: "right",
      value: (r) => r.avgResults,
      render: (r) => (r.isZeroResult ? <span className="font-semibold text-rose-700">None</span> : num(r.avgResults)),
    },
    {
      key: "category",
      label: "Likely category",
      value: (r) => r.categorySuggestion ?? "",
      render: (r) => r.categorySuggestion ?? "—",
      sortable: false,
      hideOnMobile: true,
    },
    {
      key: "urgency",
      label: "Demand",
      value: (r) => URGENCY[r.demandUrgency]?.label ?? r.demandUrgency,
      render: (r) => <Badge className={URGENCY[r.demandUrgency]?.badge ?? URGENCY.LOW.badge}>{URGENCY[r.demandUrgency]?.label ?? r.demandUrgency}</Badge>,
      sortable: false,
      hideOnMobile: true,
    },
    {
      key: "lastSearched",
      label: "Last searched",
      align: "right",
      value: (r) => r.lastSearchedAt ?? "",
      render: (r) => (r.lastSearchedAt ? formatDateTime(r.lastSearchedAt) : "—"),
      hideOnMobile: true,
    },
    ...(canAddProduct && view !== "found"
      ? ([
          {
            key: "action",
            label: "",
            align: "right",
            sortable: false,
            value: () => "",
            render: (r) =>
              r.isZeroResult ? (
                <Link href="/catalog/new" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">
                  <PackagePlus className="size-3.5" aria-hidden />
                  Add product
                </Link>
              ) : null,
          },
        ] as Column<SearchTerm>[])
      : []),
  ];

  const exportAll = () =>
    csv.run(
      `searches_${view}_${fileStamp(range)}`,
      columns.filter((c) => c.key !== "action"),
      async () => (await fetchAll({ ...filters, sort: table.sort.key, order: table.sort.dir }).unwrap()).items
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Search analytics"
        description="What customers searched for in the app. Searches that found nothing show products you could start selling."
        breadcrumb={
          <Link href="/analytics" className="inline-flex items-center gap-1 hover:text-brand-primary">
            <ArrowLeft className="size-3.5" aria-hidden />
            Analytics
          </Link>
        }
        actions={<DateRangePicker value={range} onChange={setRange} />}
      />

      <MiniStatGrid>
        {listQ.isLoading && !meta ? (
          <>
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
          </>
        ) : (
          <>
            <KpiCard label="Total searches" icon={Search} value={num(totalSearches)} hint={rangeLabel(range)} />
            <KpiCard label="Found nothing" icon={SearchX} value={num(zeroSearches)} hint={totalSearches ? `${pct((zeroSearches / totalSearches) * 100, 0)} of searches` : "No searches yet"} />
            <KpiCard label="Different terms" icon={Tags} value={num(Number(meta?.terms ?? 0))} />
            <KpiCard label="Terms with no product" icon={PackagePlus} value={num(Number(meta?.zeroTerms ?? 0))} hint="Products to consider adding" />
          </>
        )}
      </MiniStatGrid>

      <ChartCard
        title={view === "zero" ? "Searches that found nothing" : view === "found" ? "Searches that found products" : "All searches"}
        description={rangeLabel(range)}
        actions={<SearchInput value={search} onChange={setSearch} placeholder="Search a term" className="w-full sm:w-64" />}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <FilterPills<View>
            label="Show"
            value={view}
            onChange={setView}
            options={[
              { id: "zero", label: "Found nothing" },
              { id: "found", label: "Found products" },
              { id: "all", label: "All" },
            ]}
          />
          {canAddProduct && view !== "found" && (
            <Link href="/catalog/new" className={btn.secondary}>
              <PackagePlus className="size-4" aria-hidden />
              Add product
            </Link>
          )}
        </div>
        <DataTable
          caption="Customer search terms"
          columns={columns}
          rows={listQ.data?.items ?? []}
          rowKey={(r) => r.query}
          exportName={`searches_${view}_${fileStamp(range)}`}
          canExport={canExport}
          emptyText={q ? `No term matches "${q}"` : view === "zero" ? "Every search found a product in this period." : "No searches in this period."}
          server={table.mode(meta?.total, listQ.isFetching, { onExport: exportAll, exporting: csv.exporting })}
        />
        {listQ.error && <p className="mt-3 text-sm text-rose-700">{apiErrorMessage(listQ.error, "Could not load searches.")}</p>}
      </ChartCard>
    </div>
  );
}
