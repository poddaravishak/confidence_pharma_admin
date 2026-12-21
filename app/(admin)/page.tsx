"use client";

import React, { useMemo } from "react";
import { useAppStore } from "@/lib/store/AppStore";
import { getSeries } from "@/lib/analytics/core";
import { LIVE_POLL_MS, useDashboardSummaryQuery, useDuesAgingQuery, useInventoryReportQuery } from "@/lib/api/analyticsApi";
import { apiErrorMessage } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { compareLabel } from "@/components/analytics/format";
import { ErrorBanner, KpiSkeleton } from "@/components/analytics/primitives";
import { useReport, useReportRange } from "@/components/analytics/useReport";
import { DashboardHeader } from "@/components/dashboard/DashboardHeader";
import { MetricCards } from "@/components/dashboard/MetricCards";
import { SalesTrend, trendWindow } from "@/components/dashboard/SalesTrend";
import { NeedsAttention } from "@/components/dashboard/NeedsAttention";
import { OrdersPipeline } from "@/components/dashboard/OrdersPipeline";
import { CategoryRevenue, TopProducts } from "@/components/dashboard/CategoryRevenue";
import { DuesAging, TopCustomers } from "@/components/dashboard/CustomerInsights";
import { DeliveryPerformance } from "@/components/dashboard/DeliveryPerformance";
import { InventoryHealth } from "@/components/dashboard/InventoryHealth";
import { StockAlerts } from "@/components/dashboard/StockAlerts";
import { CashPosition } from "@/components/dashboard/CashPosition";
import { RecentOrders } from "@/components/dashboard/RecentOrders";
import { SearchIntelligence } from "@/components/dashboard/SearchIntelligence";

const COLS: Record<number, string> = { 1: "lg:grid-cols-1", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3" };

/** A responsive row that spreads whichever widgets the role can see. */
function Row({ children, max = 3 }: { children: React.ReactNode[]; max?: number }) {
  const visible = children.filter(Boolean);
  if (!visible.length) return null;
  return <div className={cn("grid grid-cols-1 gap-6", COLS[Math.min(visible.length, max)])}>{visible}</div>;
}

const LIVE = { pollingInterval: LIVE_POLL_MS, skipPollingIfUnfocused: true } as const;

const changeOf = (a?: number, b?: number) => (a != null && b != null && b !== 0 ? ((a - b) / Math.abs(b)) * 100 : null);

export default function DashboardPage() {
  const { currentUser, currentRole, can } = useAppStore();
  const [range, setRange] = useReportRange("30d");
  const report = useReport(range);
  const { history, cmp } = report;

  const show = {
    sales: can("analytics") || can("accounts"),
    finance: can("accounts"),
    orders: can("orders"),
    customers: can("customers"),
    delivery: can("delivery"),
    inventory: can("inventory"),
    searches: can("analytics") || can("catalog"),
  };

  const summaryQ = useDashboardSummaryQuery(undefined, LIVE);
  const inventoryQ = useInventoryReportQuery(undefined, { ...LIVE, skip: !show.inventory });
  const agingQ = useDuesAgingQuery({ limit: 6 }, { ...LIVE, skip: !(show.finance || show.customers) });
  const summaryError = summaryQ.error ? apiErrorMessage(summaryQ.error, "Could not load today's numbers.") : null;
  const inventoryError = inventoryQ.error ? apiErrorMessage(inventoryQ.error, "Could not load stock.") : null;

  const spark = useMemo(() => getSeries(trendWindow(range), history), [history, range]);

  const kpis = useMemo(() => {
    const at = (date: string) => history.find((p) => p.date === date);
    const now = at(cmp.range.to);
    const before = cmp.comparable ? at(cmp.prevRange.to) : undefined;
    const aging = agingQ.data;
    const over30 = aging ? aging.totals.d31_60 + aging.totals.d61_90 + aging.totals.d90p : 0;
    const duesNow = now?.duesTotal ?? aging?.total ?? 0;
    return {
      revenue: { value: cmp.period.revenue, change: cmp.change("revenue"), spark: spark.map((p) => p.revenue) },
      grossProfit: {
        value: cmp.period.grossProfit,
        margin: cmp.period.margin,
        change: cmp.change("grossProfit"),
        spark: spark.map((p) => p.grossProfit),
      },
      orders: { value: cmp.period.orders, change: cmp.change("orders"), spark: spark.map((p) => p.orders) },
      aov: { value: cmp.period.aov, change: cmp.change("aov"), spark: spark.map((p) => (p.orders ? p.revenue / p.orders : 0)) },
      dues: {
        value: duesNow,
        change: changeOf(now?.duesTotal, before?.duesTotal),
        spark: spark.map((p) => p.duesTotal),
        accounts: aging?.accounts ?? 0,
        overdueShare: aging?.total ? (over30 / aging.total) * 100 : 0,
      },
      inventory: {
        value: now?.stockValue ?? inventoryQ.data?.value ?? 0,
        change: changeOf(now?.stockValue, before?.stockValue),
        spark: spark.map((p) => p.stockValue),
        skus: inventoryQ.data?.skus ?? 0,
      },
    };
  }, [cmp, spark, history, agingQ.data, inventoryQ.data]);

  const kpiCount = [show.sales, show.finance, show.sales || show.orders, show.sales, show.finance || show.customers, show.inventory].filter(Boolean).length;

  return (
    <div className="space-y-6">
      <DashboardHeader
        name={currentUser?.name ?? "there"}
        roleName={currentRole?.name}
        range={range}
        onRangeChange={setRange}
        can={can}
      />

      {report.error && <ErrorBanner message={report.error} onRetry={report.refetch} />}

      {report.isLoading ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6" aria-busy>
          {Array.from({ length: kpiCount || 4 }, (_, i) => (
            <KpiSkeleton key={i} />
          ))}
        </div>
      ) : (
        <MetricCards
          compareLabel={compareLabel(range)}
          revenue={show.sales ? kpis.revenue : undefined}
          grossProfit={show.finance ? kpis.grossProfit : undefined}
          orders={show.sales || show.orders ? kpis.orders : undefined}
          aov={show.sales ? kpis.aov : undefined}
          dues={show.finance || show.customers ? kpis.dues : undefined}
          inventory={show.inventory ? kpis.inventory : undefined}
        />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {show.sales && (
          <div className="min-w-0 lg:col-span-2">
            <SalesTrend
              history={history}
              range={range}
              showFinance={show.finance}
              loading={report.isLoading}
              error={report.error}
              onRetry={report.refetch}
            />
          </div>
        )}
        <div className={cn("min-w-0", !show.sales && "lg:col-span-3")}>
          <NeedsAttention summary={summaryQ.data} can={can} loading={summaryQ.isLoading} error={summaryError} onRetry={summaryQ.refetch} />
        </div>
      </div>

      <Row>
        {[
          show.orders && (
            <OrdersPipeline key="pipeline" pipeline={summaryQ.data?.pipeline} loading={summaryQ.isLoading} error={summaryError} onRetry={summaryQ.refetch} />
          ),
          show.sales && (
            <CategoryRevenue
              key="cat"
              points={cmp.currentPoints}
              previous={cmp.previousPoints}
              comparable={cmp.comparable}
              categories={report.categories}
              loading={report.isLoading}
              error={report.error}
              onRetry={report.refetch}
            />
          ),
          show.sales && <TopProducts key="top" range={range} showMargin={show.finance} />,
        ]}
      </Row>

      <Row max={2}>
        {[
          show.sales && show.customers && <TopCustomers key="cust" range={range} />,
          (show.finance || show.customers) && <DuesAging key="aging" limit={6} />,
        ]}
      </Row>

      {show.delivery && (
        <DeliveryPerformance
          summary={cmp.period}
          points={cmp.currentPoints}
          riders={report.riders}
          loading={report.isLoading}
          error={report.error}
          onRetry={report.refetch}
        />
      )}

      <Row>
        {[
          show.inventory && (
            <InventoryHealth key="inv" report={inventoryQ.data} loading={inventoryQ.isLoading} error={inventoryError} onRetry={inventoryQ.refetch} />
          ),
          show.inventory && (
            <StockAlerts key="alerts" report={inventoryQ.data} loading={inventoryQ.isLoading} error={inventoryError} onRetry={inventoryQ.refetch} />
          ),
          show.finance && <CashPosition key="cash" summary={summaryQ.data} loading={summaryQ.isLoading} error={summaryError} onRetry={summaryQ.refetch} />,
        ]}
      </Row>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {show.orders && (
          <div className={cn("min-w-0", show.searches ? "lg:col-span-2" : "lg:col-span-3")}>
            <RecentOrders />
          </div>
        )}
        {show.searches && (
          <div className={cn("min-w-0", !show.orders && "lg:col-span-3")}>
            <SearchIntelligence />
          </div>
        )}
      </div>
    </div>
  );
}
