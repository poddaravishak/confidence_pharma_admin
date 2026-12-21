"use client";

import { useMemo, useState } from "react";
import {
  DateRange,
  RangePreset,
  comparePrevious,
  dhakaToday,
  previousRange,
  rangeLength,
  resolveRange,
  trendWindow,
} from "@/lib/analytics/core";
import { LIVE_POLL_MS, useAnalyticsDailyQuery } from "@/lib/api/analyticsApi";
import { apiErrorMessage } from "@/lib/api/types";

/** Date range state for the dashboard and /analytics, anchored to today in Dhaka. */
export function useReportRange(initial: RangePreset = "30d") {
  return useState<DateRange>(() => resolveRange(initial));
}

/** Ranges longer than this are shown without a comparison, to keep the request small. */
const COMPARE_MAX_DAYS = 200;

/**
 * Daily figures from the API for the selected range, the trend window and the
 * comparison period, fetched in one request and summarised on the client.
 */
export function useReport(range: DateRange) {
  const today = dhakaToday();
  const win = trendWindow(range);
  const prev = previousRange(range);
  const compare = rangeLength(range) <= COMPARE_MAX_DAYS;
  const from = [win.from, range.from, compare ? prev.from : range.from].sort()[0];
  const live = range.to >= today;

  const q = useAnalyticsDailyQuery(
    { from, to: range.to },
    { pollingInterval: live ? LIVE_POLL_MS : 0, skipPollingIfUnfocused: true, refetchOnMountOrArgChange: 30 }
  );

  const history = useMemo(() => q.data?.points ?? [], [q.data]);
  const cmp = useMemo(() => {
    const c = comparePrevious(range, history, today);
    return compare ? c : { ...c, comparable: false, change: () => null };
  }, [range, history, today, compare]);

  return {
    history,
    cmp,
    categories: q.data?.categories ?? [],
    riders: q.data?.riders ?? [],
    today,
    /** First load (no data yet). */
    isLoading: q.isLoading,
    /** Any request in flight, including background refreshes. */
    isFetching: q.isFetching,
    error: q.error ? apiErrorMessage(q.error, "Could not load the report.") : null,
    refetch: q.refetch,
  };
}

export type Report = ReturnType<typeof useReport>;
