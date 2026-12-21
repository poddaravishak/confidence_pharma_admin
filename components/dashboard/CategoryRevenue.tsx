"use client";

import React, { useMemo } from "react";
import { DailyPoint, categoryTotals } from "@/lib/analytics/core";
import { useAnalyticsProductsQuery, type RangeArgs } from "@/lib/api/analyticsApi";
import { apiErrorMessage } from "@/lib/api/types";
import { CardState, ChartCard, Delta, HBarList, SegmentedBar } from "@/components/analytics/primitives";
import { categoryColor } from "@/components/analytics/theme";
import { num, pct, takaCompact } from "@/components/analytics/format";

/** Category mix as one whole (tall segmented bar) plus a ranked list with change. */
export function CategoryRevenue({
  points,
  previous,
  comparable,
  categories,
  loading,
  error,
  onRetry,
}: {
  points: DailyPoint[];
  previous: DailyPoint[];
  comparable: boolean;
  /** Category names in catalog order (for stable colours). */
  categories: string[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const rows = useMemo(() => {
    const cur = categoryTotals(points, categories);
    const prev = Object.fromEntries(categoryTotals(previous, categories).map((c) => [c.category, c.revenue]));
    return cur
      .filter((c) => c.revenue > 0)
      .map((c) => ({
        ...c,
        color: categoryColor(c.category, Math.max(0, categories.indexOf(c.category))),
        change: comparable && prev[c.category] ? ((c.revenue - prev[c.category]) / prev[c.category]) * 100 : null,
      }));
  }, [points, previous, comparable, categories]);

  return (
    <ChartCard title="Sales by category" description="Share of net sales in the period" footerLink={{ href: "/analytics?tab=products", label: "Product analytics" }}>
      <CardState loading={loading} rows={5} error={error} onRetry={onRetry} empty={!rows.length} emptyText="No sales in this period yet">
        <SegmentedBar
          tall
          label="Net sales by category"
          formatValue={takaCompact}
          parts={rows.map((r) => ({ id: r.category, label: r.category, value: r.revenue, color: r.color }))}
        />
        <ul className="mt-4 divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.category} className="flex items-center gap-3 py-2 text-sm">
              <span className="size-2.5 shrink-0 rounded-sm" style={{ background: r.color }} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-apptext-primary" title={r.category}>
                {r.category}
              </span>
              <span className="w-9 text-right text-xs tabular-nums text-apptext-secondary">{pct(r.share, 0)}</span>
              <span className="w-14 text-right font-semibold tabular-nums text-apptext-primary">{takaCompact(r.revenue)}</span>
              <Delta value={r.change} className="hidden w-16 justify-end sm:inline-flex lg:hidden 2xl:inline-flex" />
            </li>
          ))}
        </ul>
      </CardState>
    </ChartCard>
  );
}

/** Best sellers in the range, straight from the server (top N by net sales). */
export function TopProducts({ range, n = 10, showMargin }: { range: RangeArgs; n?: number; showMargin: boolean }) {
  const q = useAnalyticsProductsQuery({ from: range.from, to: range.to, page: 1, limit: n, sort: "revenue", order: "desc" });
  const items = q.data?.items ?? [];
  return (
    <ChartCard title={`Top ${n} products`} description="Ranked by net sales" footerLink={{ href: "/analytics?tab=products", label: "All products" }}>
      <CardState
        loading={q.isLoading}
        rows={6}
        error={q.error ? apiErrorMessage(q.error, "Could not load products.") : null}
        onRetry={q.refetch}
      >
        <HBarList
          emptyText="No product sales in this period yet"
          items={items.map((p) => ({
            id: p.productId,
            label: p.name,
            value: p.revenue,
            display: takaCompact(p.revenue),
            href: `/catalog/${p.productId}`,
            sub: showMargin ? `${num(p.units)} ${p.packUnit || "packs"} · ${pct(p.margin)}` : `${num(p.units)} ${p.packUnit || "packs"}`,
          }))}
        />
      </CardState>
    </ChartCard>
  );
}
