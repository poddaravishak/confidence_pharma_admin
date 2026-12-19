import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";
import type { AuthState } from "@/lib/redux/authSlice";
import { signedOut, tokensRefreshed } from "@/lib/redux/authSlice";
import type { ApiEnvelope, ListArgs, Paged } from "./types";
import { toQueryParams } from "./types";

/** Backend base URL — loaded strictly from NEXT_PUBLIC_API_URL in .env / .env.local. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");

/** Origin of the API, for files served under /uploads. */
export const API_ORIGIN = API_URL.replace(/\/api\/v\d+$/, "");

const rawBaseQuery = fetchBaseQuery({
  baseUrl: API_URL,
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as { auth: AuthState }).auth.accessToken;
    if (token) headers.set("authorization", `Bearer ${token}`);
    return headers;
  },
});

/** One refresh at a time: concurrent 401s wait for the same refresh call. */
let refreshing: Promise<boolean> | null = null;

const baseQueryWithReauth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (
  args,
  api,
  extraOptions,
) => {
  if (!API_URL) {
    return {
      error: {
        status: "CUSTOM_ERROR",
        error: "NEXT_PUBLIC_API_URL is not configured in environment variables.",
      },
    };
  }
  let result = await rawBaseQuery(args, api, extraOptions);
  if (result.error?.status !== 401) return result;
  // A wrong password on the login form is a plain 401, not an expired session.
  const url = typeof args === "string" ? args : args.url;
  if (url.startsWith("/auth/login") || url.startsWith("/auth/refresh")) return result;

  const { refreshToken } = (api.getState() as { auth: AuthState }).auth;
  if (!refreshToken) {
    api.dispatch(signedOut());
    return result;
  }

  if (!refreshing) {
    refreshing = (async () => {
      const r = await rawBaseQuery(
        { url: "/auth/refresh", method: "POST", body: { refreshToken } },
        api,
        extraOptions,
      );
      const data = (r.data as ApiEnvelope<{ accessToken: string; refreshToken?: string }> | undefined)?.data;
      if (data?.accessToken) {
        api.dispatch(tokensRefreshed(data));
        return true;
      }
      api.dispatch(signedOut());
      return false;
    })().finally(() => {
      // Let the next expiry start a fresh refresh.
      setTimeout(() => (refreshing = null), 0);
    });
  }

  if (await refreshing) result = await rawBaseQuery(args, api, extraOptions);
  return result;
};

/**
 * Every cache tag the admin uses. A mutation invalidates the tags of the lists it
 * changes, so other screens refetch only what is stale.
 */
export const TAGS = [
  "Me",
  "Product",
  "Category",
  "Brand",
  "Unit",
  "DosageForm",
  "PriceHistory",
  "Warehouse",
  "Batch",
  "Movement",
  "Adjustment",
  "StockCount",
  "Transfer",
  "Supplier",
  "SupplierPayment",
  "Purchase",
  "PurchaseOrder",
  "Customer",
  "CustomerPayment",
  "Receivable",
  "Order",
  "Rider",
  "DeliveryRun",
  "Settlement",
  "Return",
  "CreditNote",
  "Wallet",
  "Transaction",
  "Expense",
  "ExpenseCategory",
  "Employee",
  "PayItem",
  "Payroll",
  "User",
  "Role",
  "Setting",
  "Notification",
  "AuditLog",
  "Message",
  "Analytics",
] as const;
export type Tag = (typeof TAGS)[number];

export const baseApi = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithReauth,
  tagTypes: TAGS,
  // Lists stay cached for 60s after the last screen using them unmounts.
  keepUnusedDataFor: 60,
  refetchOnReconnect: true,
  endpoints: () => ({}),
});

/* ------------------------------------------------------------------ */
/* Helpers used by the endpoint files                                  */
/* ------------------------------------------------------------------ */

/** `{ success, data }` → `data` */
export const unwrap = <T,>(res: ApiEnvelope<T>): T => res.data;

/** `{ success, data, meta }` → `{ items, meta }` (meta always present). */
export const unwrapPage = <T,>(res: ApiEnvelope<T[]>): Paged<T> => ({
  items: res.data,
  meta: res.meta ?? { page: 1, limit: res.data.length, total: res.data.length, totalPages: 1, hasNext: false },
});

/** GET with list params. */
export const listQuery = (url: string, args?: ListArgs) => ({ url, params: toQueryParams(args) });

/** Tags for a page of rows: one per row plus the LIST tag, so creates and deletes refetch the page. */
export function pageTags<T extends Tag>(type: T, page: Paged<{ id: string }> | undefined) {
  return [
    ...(page?.items ?? []).map((r) => ({ type, id: r.id }) as const),
    { type, id: "LIST" } as const,
  ];
}
