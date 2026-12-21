"use client";

import React, { useMemo } from "react";
import { Clock, PackageMinus, Truck, XCircle } from "lucide-react";
import { bucketize, getSeries, isEmptyPeriod } from "@/lib/analytics/core";
import { trendWindow } from "@/components/dashboard/SalesTrend";
import {
  RiderRow,
  riderColumns,
  useRiderRows,
} from "@/components/dashboard/DeliveryPerformance";
import {
  CardState,
  ChartCard,
  HBarList,
  KpiCard,
  KpiSkeleton,
} from "../primitives";
import { TimeSeriesChart, labelRows } from "../charts";
import { DataTable, Column } from "../DataTable";
import { SERIES, STATUS } from "../theme";
import { num, pct, rangeLabel, taka } from "../format";
import {
  GranularityPills,
  MiniStatGrid,
  TabProps,
  fileStamp,
  reportState,
  useGranularity,
} from "./shared";

export function DeliveryTab({
  history,
  range,
  cmp,
  report,
  canExport,
  compareLabel,
}: TabProps) {
  const s = cmp.period;
  const state = reportState(report);
  const win = useMemo(() => trendWindow(range), [range]);
  const gran = useGranularity(win);
  const winPoints = useMemo(() => getSeries(win, history), [history, win]);
  const rows = useMemo(
    () =>
      labelRows(bucketize(winPoints, gran.value), gran.value).map((r) => ({
        ...r,
        fullDelivered: r.delivered,
      })),
    [winPoints, gran.value],
  );
  const noDrops =
    winPoints.every((p) => !p.delivered && !p.partial && !p.failed) ||
    isEmptyPeriod(winPoints);
  const riderRows = useRiderRows(cmp.currentPoints, report.riders);

  const columns: Column<RiderRow>[] = useMemo(
    () => [
      ...riderColumns({ cashInHand: true }),
      {
        key: "failedRate",
        label: "Fail rate",
        align: "right",
        value: (r) => Number(r.failedRate.toFixed(1)),
        render: (r) => pct(r.failedRate),
        hideOnMobile: true,
      },
      {
        key: "returnsValue",
        label: "Goods returned",
        align: "right",
        value: (r) => Math.round(r.returnsValue),
        render: (r) => taka(r.returnsValue),
        hideOnMobile: true,
      },
    ],
    [],
  );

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
            <KpiCard
              label="Delivery attempts"
              icon={Truck}
              value={num(s.attempts)}
              delta={cmp.change("attempts")}
              compareLabel={compareLabel}
            />
            <KpiCard
              label="On time"
              icon={Clock}
              value={pct(s.onTimeRate)}
              delta={cmp.change("onTimeRate")}
              compareLabel={compareLabel}
            />
            <KpiCard
              label="Partial deliveries"
              icon={PackageMinus}
              value={pct(s.partialRate)}
              delta={cmp.change("partialRate")}
              upIsGood={false}
              compareLabel={compareLabel}
            />
            <KpiCard
              label="Failed deliveries"
              icon={XCircle}
              value={pct(s.failedRate)}
              delta={cmp.change("failedRate")}
              upIsGood={false}
              compareLabel={compareLabel}
            />
          </>
        )}
      </MiniStatGrid>

      <ChartCard
        title="Delivery outcomes"
        description={`Full, partial and failed drops per ${gran.value} · ${rangeLabel(win)}`}
        actions={
          <GranularityPills
            value={gran.value}
            options={gran.options}
            onChange={gran.set}
          />
        }
      >
        <CardState
          {...state}
          empty={noDrops}
          emptyText="No deliveries in this period"
          height={260}
        >
          <TimeSeriesChart
            data={rows}
            series={[
              {
                key: "fullDelivered",
                label: "Delivered in full",
                color: STATUS.good,
                kind: "bar",
                stackId: "o",
              },
              {
                key: "partial",
                label: "Partial",
                color: STATUS.warning,
                kind: "bar",
                stackId: "o",
              },
              {
                key: "failed",
                label: "Failed",
                color: STATUS.critical,
                kind: "bar",
                stackId: "o",
              },
            ]}
            height={260}
            label="Delivery outcomes over time"
            yFormat={(v) => num(v)}
            valueFormat={(v) => `${num(v)} orders`}
            footer={(r) => `On time ${pct(Number(r.onTimeRate ?? 0), 0)}`}
          />
        </CardState>
      </ChartCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard
          title="On-time rate"
          description="Share of completed drops inside the promised window"
        >
          <CardState
            {...state}
            empty={noDrops}
            emptyText="No deliveries in this period"
            height={220}
          >
            <TimeSeriesChart
              data={rows}
              series={[
                {
                  key: "onTimeRate",
                  label: "On time",
                  color: SERIES.revenue,
                  kind: "line",
                },
              ]}
              height={220}
              label="On-time delivery rate over time"
              includeZero={false}
              yFormat={(v) => `${v}%`}
              valueFormat={(v) => pct(v)}
            />
          </CardState>
        </ChartCard>
        <ChartCard
          title="Deliveries by rider"
          description="Completed drops in the period"
        >
          <CardState {...state} rows={5}>
            <HBarList
              emptyText="No deliveries in this period"
              items={[...riderRows]
                .sort((a, b) => b.deliveries - a.deliveries)
                .map((r) => ({
                  id: r.riderId,
                  label: r.name,
                  value: r.deliveries,
                  display: num(r.deliveries),
                  sub: `${pct(r.onTimeRate, 0)} on time`,
                }))}
            />
          </CardState>
        </ChartCard>
      </div>

      <ChartCard title="Rider leaderboard" description={rangeLabel(range)}>
        <CardState {...state} rows={6}>
          <DataTable
            caption="Rider deliveries, exceptions and cash"
            columns={columns}
            rows={riderRows}
            rowKey={(r) => r.riderId}
            initialSort={{ key: "deliveries", dir: "desc" }}
            exportName={`riders_${fileStamp(range)}`}
            canExport={canExport}
            emptyText="No riders yet"
          />
        </CardState>
      </ChartCard>
    </div>
  );
}
