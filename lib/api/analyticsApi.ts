import type { DailyReport, DuesAgingRow } from "@/lib/analytics/core";
import { baseApi, listQuery, unwrap, unwrapPage } from "./baseApi";
import type { ApiEnvelope, ListArgs, Paged } from "./types";

/**
 * Dashboard and /analytics aggregates (backend: src/routes/reports.routes.ts).
 * Every query is keyed by its date range, so switching back to a range you
 * already looked at is instant. Orders, returns, stock and payment changes
 * invalidate the "Analytics" tag.
 */

export interface RangeArgs {
  from: string;
  to: string;
}

export interface ProductPerformance {
  productId: string;
  name: string;
  sku: string;
  category: string;
  packUnit: string;
  units: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  margin: number;
  returnsValue: number;
  returnRate: number;
  share: number;
}

export interface CustomerPerformance {
  id: string;
  name: string;
  type: string | null;
  verificationStatus: string;
  orders: number;
  revenue: number;
  share: number;
  due: number;
  limit: number;
  utilization: number;
}

export interface DuesAgingReport {
  total: number;
  accounts: number;
  totals: Record<"d0_30" | "d31_60" | "d61_90" | "d90p", number>;
  rows: DuesAgingRow[];
}

interface UnitInfo {
  baseUnit: string;
  packUnit: string;
  unitsPerPack: number;
}

export interface InventoryReport {
  today: string;
  value: number;
  expiredValue: number;
  expiredBatches: number;
  holdValue: number;
  expiry: Record<"UNDER_30" | "UNDER_60" | "UNDER_90", { batches: number; value: number }>;
  skus: number;
  outCount: number;
  lowCount: number;
  byCategory: { category: string; value: number }[];
  outOfStock: (UnitInfo & { productId: string; name: string; reorderLevel: number })[];
  lowStock: (UnitInfo & { productId: string; name: string; sellable: number; reorderLevel: number })[];
  expiring: (UnitInfo & { batchId: string; batchNumber: string; expiryDate: string; daysLeft: number; quantity: number; name: string })[];
}

export interface StockRegisterRow extends UnitInfo {
  productId: string;
  name: string;
  sku: string;
  category: string;
  reorderLevel: number;
  /** Sellable stock in base units. */
  sellable: number;
  value: number;
  /** Packs sold in the range. */
  sold: number;
  daysOfCover: number | null;
  nearestExpiryDays: number | null;
  status: "OUT_OF_STOCK" | "LOW_STOCK" | "IN_STOCK";
}

export interface DashboardSummary {
  today: string;
  pipeline: Record<string, { count: number; value: number }>;
  queues: {
    kyc: { count: number; names: string[] };
    toInspect: { count: number; value: number };
    rmas: { count: number; names: string[] };
    returnsInTransit: number;
    openReturns: { count: number; value: number };
    ridersWithCash: { count: number; value: number };
    pendingAdjustments: { count: number; value: number };
    reorder: { out: number; low: number };
    expiredBatches: number;
    unreadMessages: number;
  };
  accounts: { id: string; accountName: string; accountType: "CASH" | "BANK" | "MFS_BKASH" | "MFS_NAGAD"; currentBalance: number }[];
  riderCash: number;
}

export interface SearchTerm {
  query: string;
  searchCount: number;
  avgResults: number;
  isZeroResult: boolean;
  categorySuggestion: string | null;
  demandUrgency: "HIGH" | "MEDIUM" | "LOW";
  lastSearchedAt: string | null;
}

const TAG = { type: "Analytics" as const };

export const analyticsApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    analyticsDaily: b.query<DailyReport, RangeArgs>({
      query: (args) => ({ url: "/analytics/daily", params: args }),
      transformResponse: (r: ApiEnvelope<DailyReport>) => unwrap(r),
      providesTags: [{ ...TAG, id: "DASHBOARD" }, { ...TAG, id: "DAILY" }],
    }),
    analyticsProducts: b.query<Paged<ProductPerformance>, RangeArgs & ListArgs>({
      query: (args) => listQuery("/analytics/products", args),
      transformResponse: (r: ApiEnvelope<ProductPerformance[]>) => unwrapPage(r),
      providesTags: [{ ...TAG, id: "DASHBOARD" }, { ...TAG, id: "PRODUCTS" }],
    }),
    analyticsProductDaily: b.query<{ date: string; units: number; revenue: number }[], RangeArgs & { id: string }>({
      query: ({ id, ...range }) => ({ url: `/analytics/products/${id}/daily`, params: range }),
      transformResponse: (r: ApiEnvelope<{ date: string; units: number; revenue: number }[]>) => unwrap(r),
      providesTags: [{ ...TAG, id: "DASHBOARD" }, { ...TAG, id: "PRODUCTS" }],
    }),
    analyticsCustomers: b.query<Paged<CustomerPerformance>, RangeArgs & ListArgs>({
      query: (args) => listQuery("/analytics/customers", args),
      transformResponse: (r: ApiEnvelope<CustomerPerformance[]>) => unwrapPage(r),
      providesTags: [{ ...TAG, id: "DASHBOARD" }, { ...TAG, id: "CUSTOMERS" }],
    }),
    duesAging: b.query<DuesAgingReport, { limit?: number } | void>({
      query: (args) => ({ url: "/analytics/dues-aging", params: args ?? {} }),
      transformResponse: (r: ApiEnvelope<DuesAgingReport>) => unwrap(r),
      providesTags: [{ ...TAG, id: "DASHBOARD" }, { ...TAG, id: "DUES" }],
    }),
    inventoryReport: b.query<InventoryReport, void>({
      query: () => "/analytics/inventory",
      transformResponse: (r: ApiEnvelope<InventoryReport>) => unwrap(r),
      providesTags: [{ ...TAG, id: "DASHBOARD" }, { ...TAG, id: "INVENTORY" }],
    }),
    stockRegister: b.query<Paged<StockRegisterRow>, RangeArgs & ListArgs>({
      query: (args) => listQuery("/analytics/inventory/products", args),
      transformResponse: (r: ApiEnvelope<StockRegisterRow[]>) => unwrapPage(r),
      providesTags: [{ ...TAG, id: "DASHBOARD" }, { ...TAG, id: "INVENTORY" }],
    }),
    dashboardSummary: b.query<DashboardSummary, void>({
      query: () => "/analytics/dashboard-summary",
      transformResponse: (r: ApiEnvelope<DashboardSummary>) => unwrap(r),
      providesTags: [{ ...TAG, id: "DASHBOARD" }, { ...TAG, id: "SUMMARY" }],
    }),
    searchTerms: b.query<Paged<SearchTerm>, RangeArgs & ListArgs & { zero?: "true" | "false" }>({
      query: (args) => listQuery("/analytics/search-terms", args),
      transformResponse: (r: ApiEnvelope<SearchTerm[]>) => unwrapPage(r),
      providesTags: [{ ...TAG, id: "DASHBOARD" }, { ...TAG, id: "SEARCHES" }],
    }),
  }),
});

export const {
  useAnalyticsDailyQuery,
  useAnalyticsProductsQuery,
  useAnalyticsProductDailyQuery,
  useAnalyticsCustomersQuery,
  useDuesAgingQuery,
  useInventoryReportQuery,
  useStockRegisterQuery,
  useDashboardSummaryQuery,
  useSearchTermsQuery,
} = analyticsApi;

/** Keeps the dashboard fresh while it is open. */
export const LIVE_POLL_MS = 60_000;
