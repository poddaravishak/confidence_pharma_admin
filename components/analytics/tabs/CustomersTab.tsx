"use client";

import React, { useMemo, useState } from "react";
import { HandCoins, ReceiptText, Store, UserPlus } from "lucide-react";
import { bucketize, getSeries } from "@/lib/analytics/core";
import {
  analyticsApi,
  useAnalyticsCustomersQuery,
  useDuesAgingQuery,
  type CustomerPerformance,
} from "@/lib/api/analyticsApi";
import { apiErrorMessage } from "@/lib/api/types";
import { useDebounced } from "@/lib/hooks/useDebounced";
import { trendWindow } from "@/components/dashboard/SalesTrend";
import {
  DuesAging,
  TopCustomers,
} from "@/components/dashboard/CustomerInsights";
import { Badge, SearchInput, Switch } from "@/components/ui";
import { CardState, ChartCard, KpiCard, KpiSkeleton } from "../primitives";
import { TimeSeriesChart, labelRows } from "../charts";
import { DataTable, Column, useCsvExport, useServerTable } from "../DataTable";
import { SERIES } from "../theme";
import { num, pct, rangeLabel, taka, takaCompact } from "../format";
import { MiniStatGrid, TabProps, fileStamp, reportState } from "./shared";

const TYPE_LABEL: Record<string, string> = {
  PHARMACY: "Pharmacy",
  CLINIC: "Clinic",
  DIAGNOSTIC_CENTER: "Diagnostic centre",
  HOSPITAL: "Hospital",
  HEALTHCARE_BIZ: "Healthcare business",
  SURGICAL_STORE: "Surgical store",
};

const typeLabel = (t: string | null) =>
  t
    ? (TYPE_LABEL[t] ??
      t
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/^\w/, (c) => c.toUpperCase()))
    : "";

const STATUS_BADGE: Record<string, string> = {
  APPROVED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  PENDING: "border-amber-200 bg-amber-50 text-amber-800",
  UNDER_REVIEW: "border-sky-200 bg-sky-50 text-sky-700",
  REJECTED: "border-slate-200 bg-slate-100 text-slate-500",
  SUSPENDED: "border-rose-200 bg-rose-50 text-rose-700",
};

export function CustomersTab({
  history,
  range,
  cmp,
  report,
  canExport,
  compareLabel,
}: TabProps) {
  const rangeArgs = { from: range.from, to: range.to };
  const state = reportState(report);
  const win = useMemo(() => trendWindow(range), [range]);
  const weekly = useMemo(
    () => labelRows(bucketize(getSeries(win, history), "week"), "week"),
    [history, win],
  );

  const agingQ = useDuesAgingQuery({ limit: 8 });

  /* ---- register (server paged) ---- */
  const [search, setSearch] = useState("");
  const [onlyActive, setOnlyActive] = useState(false);
  const q = useDebounced(search.trim());
  const table = useServerTable(
    { key: "revenue", dir: "desc" },
    { resetKey: [q, onlyActive, range.from, range.to], itemLabel: "customers" },
  );
  const filters = {
    ...rangeArgs,
    q: q || undefined,
    active: onlyActive ? ("true" as const) : undefined,
  };
  const listQ = useAnalyticsCustomersQuery({ ...filters, ...table.args });
  const [fetchAll] = analyticsApi.endpoints.analyticsCustomers.useLazyQuery();
  const csv = useCsvExport();
  const meta = listQ.data?.meta;

  const activeAccounts = Number(meta?.activeAccounts ?? 0);
  const registered = Number(meta?.registeredAccounts ?? 0);
  const totalRevenue = Number(meta?.totalRevenue ?? 0);

  const columns: Column<CustomerPerformance>[] = [
    {
      key: "name",
      label: "Customer",
      value: (r) => r.name,
      render: (r) => (
        <span className="block min-w-0">
          <span className="block truncate font-medium">{r.name}</span>
          {r.type && (
            <span className="block text-xs text-apptext-secondary">
              {typeLabel(r.type)}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "status",
      label: "KYC",
      value: (r) => r.verificationStatus,
      render: (r) => (
        <Badge
          className={
            STATUS_BADGE[r.verificationStatus] ?? STATUS_BADGE.REJECTED
          }
        >
          {r.verificationStatus.replace("_", " ").toLowerCase()}
        </Badge>
      ),
      hideOnMobile: true,
    },
    {
      key: "orders",
      label: "Orders",
      align: "right",
      value: (r) => r.orders,
      render: (r) => num(r.orders),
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
    {
      key: "due",
      label: "Due now",
      align: "right",
      value: (r) => r.due,
      render: (r) => taka(r.due),
    },
    {
      key: "utilization",
      label: "Credit used",
      align: "right",
      value: (r) => Number(r.utilization.toFixed(1)),
      render: (r) =>
        r.limit ? (
          <span
            className={
              r.utilization > 80 ? "font-semibold text-rose-700" : undefined
            }
          >
            {pct(r.utilization, 0)}
          </span>
        ) : (
          "—"
        ),
      hideOnMobile: true,
    },
  ];

  const exportAll = () =>
    csv.run(
      `customers_${fileStamp(range)}`,
      columns,
      async () =>
        (
          await fetchAll({
            ...filters,
            sort: table.sort.key,
            order: table.sort.dir,
          }).unwrap()
        ).items,
    );

  const kpisLoading = (listQ.isLoading && !meta) || report.isLoading;

  return (
    <div className="space-y-6">
      <MiniStatGrid>
        {kpisLoading ? (
          <>
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              label="Customers who bought"
              icon={Store}
              value={num(activeAccounts)}
              hint={`of ${num(registered)} registered`}
            />
            <KpiCard
              label="Sales per buying customer"
              icon={ReceiptText}
              value={takaCompact(
                activeAccounts ? totalRevenue / activeAccounts : 0,
              )}
              hint="Net sales ÷ customers who bought"
            />
            <KpiCard
              label="New accounts"
              icon={UserPlus}
              value={num(cmp.period.newCustomers)}
              delta={cmp.change("newCustomers")}
              compareLabel={compareLabel}
            />
            <KpiCard
              label="Customer dues"
              icon={HandCoins}
              value={agingQ.data ? takaCompact(agingQ.data.total) : "—"}
              hint={
                agingQ.data
                  ? `${num(agingQ.data.accounts)} accounts owe`
                  : "Loading…"
              }
            />
          </>
        )}
      </MiniStatGrid>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <TopCustomers range={rangeArgs} n={8} />
        <DuesAging limit={8} />
      </div>

      <ChartCard
        title="New customer accounts"
        description={`Accounts registered per week · ${rangeLabel(win)}`}
      >
        <CardState
          {...state}
          empty={!weekly.some((r) => r.newCustomers > 0)}
          emptyText="No new accounts in this period"
          height={220}
        >
          <TimeSeriesChart
            data={weekly}
            series={[
              {
                key: "newCustomers",
                label: "New accounts",
                color: SERIES.revenue,
                kind: "bar",
              },
            ]}
            height={220}
            label="New customer accounts per week"
            yFormat={(v) => num(v)}
            valueFormat={(v) => `${num(v)} accounts`}
          />
        </CardState>
      </ChartCard>

      <ChartCard
        title="Customer register"
        description={rangeLabel(range)}
        actions={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search name or phone"
              className="w-full sm:w-56"
            />
            <div className="w-56">
              <Switch
                checked={onlyActive}
                onChange={setOnlyActive}
                label="Only customers who bought"
              />
            </div>
          </div>
        }
      >
        <DataTable
          caption="Customer sales and dues"
          columns={columns}
          rows={listQ.data?.items ?? []}
          rowKey={(r) => r.id}
          exportName={`customers_${fileStamp(range)}`}
          canExport={canExport}
          emptyText={q ? `No customer matches "${q}"` : "No customers to show"}
          server={table.mode(meta?.total, listQ.isFetching, {
            onExport: exportAll,
            exporting: csv.exporting,
          })}
        />
        {listQ.error && (
          <p className="mt-3 text-sm text-rose-700">
            {apiErrorMessage(listQ.error, "Could not load customers.")}
          </p>
        )}
      </ChartCard>
    </div>
  );
}
