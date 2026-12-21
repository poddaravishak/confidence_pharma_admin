/** Envelope every API route returns. */
export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  meta?: PageMeta;
  error?: { code: string; message: string; details?: unknown };
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  /** Some lists add totals for the whole filtered set (e.g. totalDue, totalPayable, statusCounts). */
  [extra: string]: unknown;
}

/** One page of a server-paginated list. */
export interface Paged<T> {
  items: T[];
  meta: PageMeta;
}

/**
 * Arguments for every list endpoint. `page` turns pagination on; leave it out to
 * get the full list (for dropdowns). Any other key is sent as a filter.
 */
export interface ListArgs {
  page?: number;
  limit?: number;
  q?: string;
  sort?: string;
  order?: "asc" | "desc";
  [filter: string]: string | number | boolean | undefined | null;
}

/** Drops empty values so cache keys stay stable and URLs stay short. */
export function toQueryParams(args: ListArgs = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(args)) {
    if (v === undefined || v === null || v === "" || v === "ALL" || v === "all") continue;
    out[k] = String(v);
  }
  return out;
}

export interface ApiErrorShape {
  status: number | string;
  message: string;
  code?: string;
  fields?: Record<string, string>;
}

/** Human message from any RTK Query error. */
export function apiErrorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (!err || typeof err !== "object") return fallback;
  const e = err as { status?: unknown; data?: unknown; error?: string; message?: string };
  const data = e.data as
    | {
        error?: {
          message?: string;
          fields?: Record<string, string>;
          details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] };
        };
        message?: string;
      }
    | undefined;
  const fields = data?.error?.fields;
  if (fields && Object.keys(fields).length > 0 && data?.error?.message === "Validation failed") {
    return `Validation failed (${Object.entries(fields)
      .slice(0, 3)
      .map(([k, v]) => `${k}: ${v}`)
      .join("; ")})`;
  }
  const fieldErrors = data?.error?.details?.fieldErrors;
  if (fieldErrors && Object.keys(fieldErrors).length > 0 && data?.error?.message === "Validation failed") {
    const list = Object.entries(fieldErrors)
      .flatMap(([k, msgs]) => (msgs?.[0] ? [`${k}: ${msgs[0]}`] : []))
      .slice(0, 3);
    if (list.length > 0) return `Validation failed (${list.join("; ")})`;
  }
  if (data?.error?.message) return data.error.message;
  if (data?.message) return data.message;
  if (e.status === "FETCH_ERROR") return "Cannot reach the server. Check that the API is running.";
  if (e.error) return e.error;
  if (e.message) return e.message;
  return fallback;
}
