/**
 * Date ranges and aggregation helpers for the dashboard and /analytics.
 *
 * The numbers come from the API (GET /analytics/daily and friends); this file
 * only slices, sums and compares them on the client. Days are Bangladesh days.
 */

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;
const DHAKA_OFFSET_MS = 6 * 3_600_000;

export const toDayMs = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const fromDayMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => fromDayMs(toDayMs(iso) + n * DAY_MS);
/** Whole days from `a` to `b` (b − a). */
export const diffDays = (a: string, b: string) => Math.round((toDayMs(b) - toDayMs(a)) / DAY_MS);
export const weekdayOf = (iso: string) => new Date(toDayMs(iso)).getUTCDay();
const daysInMonth = (iso: string) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).getUTCDate();

/** Today's date in Dhaka (YYYY-MM-DD). */
export function dhakaToday(now = Date.now()): string {
  return new Date(now + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Share of today already gone in Dhaka (0–1), used to compare "today so far" with yesterday. */
export function dayProgress(now = Date.now()): number {
  const ms = (now + DHAKA_OFFSET_MS) % DAY_MS;
  return Math.min(1, Math.max(0.05, ms / DAY_MS));
}

/** How far back the date picker goes. */
export const HISTORY_LIMIT_DAYS = 730;
export const historyStart = (today = dhakaToday()) => addDays(today, -(HISTORY_LIMIT_DAYS - 1));

/* ------------------------------------------------------------------ */
/* Ranges                                                              */
/* ------------------------------------------------------------------ */

export type RangePreset = "today" | "7d" | "30d" | "90d" | "mtd" | "custom";

export interface DateRange {
  preset: RangePreset;
  /** Inclusive, YYYY-MM-DD */
  from: string;
  /** Inclusive, YYYY-MM-DD */
  to: string;
}

export const RANGE_PRESETS: { id: Exclude<RangePreset, "custom">; label: string; short: string }[] = [
  { id: "today", label: "Today", short: "Today" },
  { id: "7d", label: "Last 7 days", short: "7 days" },
  { id: "30d", label: "Last 30 days", short: "30 days" },
  { id: "90d", label: "Last 90 days", short: "90 days" },
  { id: "mtd", label: "This month", short: "This month" },
];

/** Longest custom range the reports accept (the API allows 400 days). */
export const MAX_RANGE_DAYS = 366;

export function resolveRange(
  preset: RangePreset,
  custom?: { from: string; to: string },
  today: string = dhakaToday(),
  earliest: string = historyStart(today)
): DateRange {
  const to = today;
  const clamp = (iso: string) => (iso < earliest ? earliest : iso > today ? today : iso);
  switch (preset) {
    case "today":
      return { preset, from: to, to };
    case "7d":
      return { preset, from: addDays(to, -6), to };
    case "30d":
      return { preset, from: addDays(to, -29), to };
    case "90d":
      return { preset, from: addDays(to, -89), to };
    case "mtd":
      return { preset, from: `${to.slice(0, 8)}01`, to };
    case "custom": {
      let from = clamp(custom?.from ?? addDays(to, -29));
      let end = clamp(custom?.to ?? to);
      if (from > end) [from, end] = [end, from];
      if (diffDays(from, end) + 1 > MAX_RANGE_DAYS) from = addDays(end, -(MAX_RANGE_DAYS - 1));
      return { preset, from, to: end };
    }
  }
}

export const rangeLength = (r: Pick<DateRange, "from" | "to">) => diffDays(r.from, r.to) + 1;

/** The comparison window: the same number of days just before (month-to-date compares with the same days last month). */
export function previousRange(r: DateRange): DateRange {
  if (r.preset === "mtd") {
    const y = +r.from.slice(0, 4);
    const m = +r.from.slice(5, 7) - 1;
    const prevStart = fromDayMs(Date.UTC(y, m - 1, 1));
    const prevEnd = addDays(prevStart, Math.min(rangeLength(r), daysInMonth(prevStart)) - 1);
    return { preset: "custom", from: prevStart, to: prevEnd };
  }
  const len = rangeLength(r);
  return { preset: "custom", from: addDays(r.from, -len), to: addDays(r.from, -1) };
}

/** The range a trend chart shows: at least 14 days so "Today" and "7 days" still have a shape. */
export function trendWindow(range: Pick<DateRange, "from" | "to">): Pick<DateRange, "from" | "to"> {
  return rangeLength(range) < 14 ? { from: addDays(range.to, -13), to: range.to } : { from: range.from, to: range.to };
}

/** Weeks start on Saturday, the first working day in Bangladesh. */
export function weekStart(iso: string): string {
  return addDays(iso, -((weekdayOf(iso) + 1) % 7));
}

/* ------------------------------------------------------------------ */
/* API shapes                                                          */
/* ------------------------------------------------------------------ */

export interface RiderDay {
  deliveries: number;
  partial: number;
  failed: number;
  onTime: number;
  cash: number;
  returnsValue: number;
}

/** One business day, as returned by GET /analytics/daily. */
export interface DailyPoint {
  date: string;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
  /** Today, still running. */
  isPartial: boolean;
  grossSales: number;
  returnsValue: number;
  /** Net sales: invoiced sales minus credit notes. */
  revenue: number;
  cogs: number;
  grossProfit: number;
  orders: number;
  delivered: number;
  partial: number;
  failed: number;
  onTime: number;
  returnsCount: number;
  newCustomers: number;
  cashCollected: number;
  expenses: number;
  salaries: number;
  /** Net sales per category name. */
  byCategory: Record<string, number>;
  riders: Record<string, RiderDay>;
  returnsByReason: Record<string, number>;
  /** Closing stock value at cost. */
  stockValue: number;
  /** Closing customer dues. */
  duesTotal: number;
}

export interface RiderInfo {
  id: string;
  name: string;
  vehicleType: string;
  cashInHand: number;
  status: string;
}

export interface DailyReport {
  from: string;
  to: string;
  today: string;
  categories: string[];
  riders: RiderInfo[];
  points: DailyPoint[];
}

/* ------------------------------------------------------------------ */
/* Aggregation                                                         */
/* ------------------------------------------------------------------ */

export interface Summary {
  days: number;
  grossSales: number;
  returnsValue: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  /** Gross margin, 0–100 */
  margin: number;
  orders: number;
  aov: number;
  delivered: number;
  partial: number;
  failed: number;
  attempts: number;
  onTime: number;
  onTimeRate: number;
  partialRate: number;
  failedRate: number;
  /** Returns as % of gross sales */
  returnRate: number;
  returnsCount: number;
  newCustomers: number;
  cashCollected: number;
  expenses: number;
  salaries: number;
}

const pctOf = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);

export function summarize(points: DailyPoint[]): Summary {
  const s = {
    grossSales: 0,
    returnsValue: 0,
    revenue: 0,
    cogs: 0,
    orders: 0,
    delivered: 0,
    partial: 0,
    failed: 0,
    onTime: 0,
    returnsCount: 0,
    newCustomers: 0,
    cashCollected: 0,
    expenses: 0,
    salaries: 0,
  };
  for (const p of points) {
    s.grossSales += p.grossSales;
    s.returnsValue += p.returnsValue;
    s.revenue += p.revenue;
    s.cogs += p.cogs;
    s.orders += p.orders;
    s.delivered += p.delivered;
    s.partial += p.partial;
    s.failed += p.failed;
    s.onTime += p.onTime;
    s.returnsCount += p.returnsCount;
    s.newCustomers += p.newCustomers;
    s.cashCollected += p.cashCollected;
    s.expenses += p.expenses;
    s.salaries += p.salaries;
  }
  const grossProfit = s.revenue - s.cogs;
  const attempts = s.delivered + s.partial + s.failed;
  return {
    days: points.length,
    ...s,
    grossProfit,
    margin: pctOf(grossProfit, s.revenue),
    aov: s.orders ? s.revenue / s.orders : 0,
    attempts,
    onTimeRate: pctOf(s.onTime, s.delivered + s.partial),
    partialRate: pctOf(s.partial, attempts),
    failedRate: pctOf(s.failed, attempts),
    returnRate: pctOf(s.returnsValue, s.grossSales + s.returnsValue),
  };
}

/** Days inside a range (inclusive). */
export function getSeries(range: Pick<DateRange, "from" | "to">, source: DailyPoint[]): DailyPoint[] {
  return source.filter((p) => p.date >= range.from && p.date <= range.to);
}

/** A copy of a day with every additive measure multiplied by `f`. */
function scalePoint(p: DailyPoint, f: number): DailyPoint {
  const scaleMap = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v * f]));
  return {
    ...p,
    grossSales: p.grossSales * f,
    returnsValue: p.returnsValue * f,
    revenue: p.revenue * f,
    cogs: p.cogs * f,
    grossProfit: p.grossProfit * f,
    orders: p.orders * f,
    delivered: p.delivered * f,
    partial: p.partial * f,
    failed: p.failed * f,
    onTime: p.onTime * f,
    returnsCount: p.returnsCount * f,
    newCustomers: p.newCustomers * f,
    cashCollected: p.cashCollected * f,
    expenses: p.expenses * f,
    salaries: p.salaries * f,
    byCategory: scaleMap(p.byCategory),
    returnsByReason: scaleMap(p.returnsByReason),
    riders: Object.fromEntries(Object.entries(p.riders).map(([k, v]) => [k, scaleMap(v as unknown as Record<string, number>) as unknown as RiderDay])),
  };
}

/** % change, or null when there is no base to compare with. */
export function changePct(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || Math.abs(previous) < 1e-9) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/** The selected period, the one before it and % changes between them. */
export function comparePrevious(range: DateRange, source: DailyPoint[], today: string = dhakaToday()) {
  const prevRange = previousRange(range);
  const currentPoints = getSeries(range, source);
  let previousPoints = getSeries(prevRange, source);
  // "Today" is still running: compare with yesterday up to the same time of day.
  if (range.from === today && range.to === today) {
    const f = dayProgress();
    previousPoints = previousPoints.map((p) => scalePoint(p, f));
  }
  const period = summarize(currentPoints);
  const prior = summarize(previousPoints);
  const comparable = previousPoints.length === rangeLength(prevRange);
  return {
    range,
    prevRange,
    period,
    prior,
    currentPoints,
    previousPoints,
    comparable,
    change: (key: keyof Summary) => (comparable ? changePct(period[key], prior[key]) : null),
  };
}

export type Comparison = ReturnType<typeof comparePrevious>;

/* ---------- buckets (day / week / month) ---------- */

export type Granularity = "day" | "week" | "month";

export interface SeriesRow extends Summary {
  key: string;
  /** First and last day covered by the bucket. */
  from: string;
  to: string;
  /** True when the bucket is incomplete (today, or a cut-off week/month). */
  incomplete: boolean;
  byCategory: Record<string, number>;
  stockValue: number;
  duesTotal: number;
}

export function bucketize(points: DailyPoint[], granularity: Granularity): SeriesRow[] {
  const groups = new Map<string, DailyPoint[]>();
  for (const p of points) {
    const key = granularity === "day" ? p.date : granularity === "week" ? weekStart(p.date) : p.date.slice(0, 7);
    const g = groups.get(key);
    if (g) g.push(p);
    else groups.set(key, [p]);
  }
  return Array.from(groups.entries()).map(([key, pts]) => {
    const byCategory: Record<string, number> = {};
    for (const p of pts) for (const [c, v] of Object.entries(p.byCategory)) byCategory[c] = (byCategory[c] ?? 0) + v;
    const expected = granularity === "day" ? 1 : granularity === "week" ? 7 : daysInMonth(pts[0].date);
    const last = pts[pts.length - 1];
    return {
      ...summarize(pts),
      key,
      from: pts[0].date,
      to: last.date,
      incomplete: pts.length < expected || pts.some((p) => p.isPartial),
      byCategory,
      stockValue: last.stockValue,
      duesTotal: last.duesTotal,
    };
  });
}

/* ---------- dimensions ---------- */

export function categoryTotals(points: DailyPoint[], categories: string[]) {
  const totals: Record<string, number> = Object.fromEntries(categories.map((c) => [c, 0]));
  for (const p of points) for (const [c, v] of Object.entries(p.byCategory)) totals[c] = (totals[c] ?? 0) + v;
  const sum = Object.values(totals).reduce((n, v) => n + v, 0);
  return Object.entries(totals)
    .map(([category, revenue]) => ({ category, revenue, share: pctOf(revenue, sum) }))
    .sort((a, b) => b.revenue - a.revenue);
}

export interface RiderTotal extends RiderDay {
  riderId: string;
  attempts: number;
  onTimeRate: number;
  partialRate: number;
  failedRate: number;
}

export function riderTotals(points: DailyPoint[]): RiderTotal[] {
  const acc: Record<string, RiderDay> = {};
  for (const p of points)
    for (const [id, d] of Object.entries(p.riders)) {
      const a = (acc[id] ??= { deliveries: 0, partial: 0, failed: 0, onTime: 0, cash: 0, returnsValue: 0 });
      a.deliveries += d.deliveries;
      a.partial += d.partial;
      a.failed += d.failed;
      a.onTime += d.onTime;
      a.cash += d.cash;
      a.returnsValue += d.returnsValue;
    }
  return Object.entries(acc)
    .map(([riderId, a]) => {
      const attempts = a.deliveries + a.failed;
      return {
        riderId,
        ...a,
        attempts,
        onTimeRate: pctOf(a.onTime, a.deliveries),
        partialRate: pctOf(a.partial, attempts),
        failedRate: pctOf(a.failed, attempts),
      };
    })
    .sort((a, b) => b.deliveries - a.deliveries);
}

export function returnsByReason(points: DailyPoint[]) {
  const acc: Record<string, number> = {};
  for (const p of points) for (const [r, v] of Object.entries(p.returnsByReason)) acc[r] = (acc[r] ?? 0) + v;
  const total = Object.values(acc).reduce((n, v) => n + v, 0);
  return Object.entries(acc)
    .filter(([, v]) => v > 0)
    .map(([reason, value]) => ({ reason, value, share: pctOf(value, total) }))
    .sort((a, b) => b.value - a.value);
}

/** Average net sales per weekday (Saturday first). */
export function weekdayProfile(points: DailyPoint[]) {
  const pts = points.filter((p) => !p.isPartial);
  const order = [6, 0, 1, 2, 3, 4, 5];
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return order.map((wd) => {
    const days = pts.filter((p) => p.weekday === wd);
    const revenue = days.reduce((n, p) => n + p.revenue, 0);
    return { weekday: wd, label: names[wd], avgRevenue: days.length ? revenue / days.length : 0, days: days.length };
  });
}

/** True when nothing at all happened in these days. */
export function isEmptyPeriod(points: DailyPoint[]) {
  return points.every((p) => !p.grossSales && !p.orders && !p.returnsCount && !p.delivered && !p.partial && !p.failed);
}

/* ------------------------------------------------------------------ */
/* Customer dues aging                                                 */
/* ------------------------------------------------------------------ */

export const AGING_BUCKETS = [
  { id: "d0_30", label: "0–30 days" },
  { id: "d31_60", label: "31–60 days" },
  { id: "d61_90", label: "61–90 days" },
  { id: "d90p", label: "90+ days" },
] as const;
export type AgingKey = (typeof AGING_BUCKETS)[number]["id"];

export interface DuesAgingRow extends Record<AgingKey, number> {
  customerId: string;
  customerName: string;
  total: number;
}
