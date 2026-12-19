"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { FormSelect } from "@/components/ui/select";

/* ------------------------------------------------------------------ */
/* Global pagination for admin list tables.                            */
/*                                                                     */
/*   const pager = usePagination(rows, { resetKey: [query, filter] }); */
/*   pager.items.map(...)            // only the rows of this page     */
/*   <Pagination {...pager.props} />  // footer under the table         */
/*                                                                     */
/* Filtering and sorting stay with the page; this only slices.         */
/* For API-backed lists use useServerPagination (below) instead.       */
/* ------------------------------------------------------------------ */

export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 10;

export type PaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: readonly number[];
  /** Noun for the count, e.g. "orders". Default "rows". */
  itemLabel?: string;
  className?: string;
};

export function usePagination<T>(
  items: T[],
  opts: { pageSize?: number; resetKey?: unknown; itemLabel?: string } = {},
) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(opts.pageSize ?? DEFAULT_PAGE_SIZE);
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const resetSig = JSON.stringify(opts.resetKey ?? null);

  // Back to page 1 whenever filters / sort change (state adjusted during render, as React recommends).
  const [seenSig, setSeenSig] = useState(resetSig);
  if (seenSig !== resetSig) {
    setSeenSig(resetSig);
    setPage(1);
  }
  // Never sit past the last page (e.g. after rows were removed).
  const current = Math.min(page, pageCount);

  const pageItems = useMemo(() => items.slice((current - 1) * pageSize, current * pageSize), [items, current, pageSize]);

  return {
    items: pageItems,
    page: current,
    pageSize,
    pageCount,
    total,
    setPage,
    props: {
      page: current,
      pageSize,
      total,
      itemLabel: opts.itemLabel,
      onPageChange: setPage,
      onPageSizeChange: (s: number) => {
        setPageSize(s);
        setPage(1);
      },
    } satisfies PaginationProps,
  };
}

/**
 * Server-driven variant: the API does the slicing.
 *
 *   const pager = useServerPagination({ resetKey: [query, filter] });
 *   const { data } = useProductsQuery({ ...pager.args, q: query });
 *   <Pagination {...pager.props(data?.meta.total)} />
 *
 * `args` ({ page, limit }) goes straight into any list query.
 */
export function useServerPagination(opts: { pageSize?: number; resetKey?: unknown; itemLabel?: string } = {}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(opts.pageSize ?? DEFAULT_PAGE_SIZE);
  const resetSig = JSON.stringify(opts.resetKey ?? null);

  const [seenSig, setSeenSig] = useState(resetSig);
  if (seenSig !== resetSig) {
    setSeenSig(resetSig);
    setPage(1);
  }

  return {
    page,
    pageSize,
    setPage,
    args: { page, limit: pageSize },
    props: (total: number | undefined) => {
      const t = total ?? 0;
      const pageCount = Math.max(1, Math.ceil(t / pageSize));
      return {
        // Never point past the last page (e.g. after rows were removed on the server).
        page: Math.min(page, pageCount),
        pageSize,
        total: t,
        itemLabel: opts.itemLabel,
        onPageChange: setPage,
        onPageSizeChange: (s: number) => {
          setPageSize(s);
          setPage(1);
        },
      } satisfies PaginationProps;
    },
  };
}

/** Page numbers with gaps: 1 … 4 5 6 … 12 */
function pageList(page: number, count: number): (number | "gap")[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const out: (number | "gap")[] = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(count - 1, page + 1);
  if (start > 2) out.push("gap");
  for (let i = start; i <= end; i++) out.push(i);
  if (end < count - 1) out.push("gap");
  out.push(count);
  return out;
}

const navBtn =
  "inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-apptext-primary disabled:pointer-events-none disabled:opacity-40";

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  itemLabel = "rows",
  className,
}: PaginationProps) {
  if (total === 0) return null;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const go = (p: number) => onPageChange(Math.min(pageCount, Math.max(1, p)));

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "flex flex-col gap-3 border-t border-slate-100 px-4 py-3 text-sm text-apptext-secondary sm:flex-row sm:items-center sm:justify-between sm:px-5",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <p className="tabular-nums">
          Showing <span className="font-semibold text-apptext-primary">{from.toLocaleString("en-US")}</span>–
          <span className="font-semibold text-apptext-primary">{to.toLocaleString("en-US")}</span> of{" "}
          <span className="font-semibold text-apptext-primary">{total.toLocaleString("en-US")}</span> {itemLabel}
        </p>
        {onPageSizeChange && (
          <div className="hidden items-center gap-2 sm:flex">
            <span className="h-4 w-px bg-slate-200" aria-hidden />
            <span className="whitespace-nowrap">Per page</span>
            <FormSelect
              aria-label="Rows per page"
              className="h-8 w-[4.5rem] rounded-lg border border-slate-200 bg-white px-2 text-sm text-apptext-primary"
              value={String(pageSize)}
              onValueChange={(v) => onPageSizeChange(Number(v))}
              options={pageSizeOptions.map((n) => ({ value: String(n), label: String(n) }))}
            />
          </div>
        )}
      </div>

      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <button type="button" className={cn(navBtn, "hidden sm:inline-flex")} onClick={() => go(1)} disabled={page === 1} aria-label="First page">
            <ChevronsLeft className="size-4" aria-hidden />
          </button>
          <button type="button" className={navBtn} onClick={() => go(page - 1)} disabled={page === 1} aria-label="Previous page">
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <div className="hidden items-center gap-1 sm:flex">
            {pageList(page, pageCount).map((p, i) =>
              p === "gap" ? (
                <span key={`g${i}`} className="w-6 text-center text-slate-400" aria-hidden>
                  …
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => go(p)}
                  aria-current={p === page ? "page" : undefined}
                  className={cn(
                    "inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-sm font-medium tabular-nums transition",
                    p === page
                      ? "bg-brand-primary text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100 hover:text-apptext-primary",
                  )}
                >
                  {p}
                </button>
              ),
            )}
          </div>
          <span className="px-2 tabular-nums sm:hidden">
            {page} / {pageCount}
          </span>
          <button type="button" className={navBtn} onClick={() => go(page + 1)} disabled={page === pageCount} aria-label="Next page">
            <ChevronRight className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={cn(navBtn, "hidden sm:inline-flex")}
            onClick={() => go(pageCount)}
            disabled={page === pageCount}
            aria-label="Last page"
          >
            <ChevronsRight className="size-4" aria-hidden />
          </button>
        </div>
      )}
    </nav>
  );
}
