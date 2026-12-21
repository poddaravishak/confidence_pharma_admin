"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { EXPIRY_META, expiryBucket, expiryText } from "@/lib/inventory";
import type { InventoryReport } from "@/lib/api/analyticsApi";
import { Badge } from "@/components/ui";
import { CardState, ChartCard } from "@/components/analytics/primitives";
import { stockText } from "@/components/analytics/format";

/** The most urgent stock problems: out-of-stock and low items, then the batches expiring first. */
export function StockAlerts({
  report,
  limit = 6,
  loading,
  error,
  onRetry,
}: {
  report?: InventoryReport;
  limit?: number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const rows = useMemo(() => {
    if (!report) return [];
    const list: { id: string; title: string; detail: string; badge: React.ReactNode; href: string }[] = [];
    for (const s of report.outOfStock)
      list.push({
        id: `out-${s.productId}`,
        title: s.name,
        detail: `Reorder level ${stockText(s.reorderLevel, s)}`,
        badge: <Badge className="border-rose-200 bg-rose-50 text-rose-700">Out of stock</Badge>,
        href: "/inventory/reorder",
      });
    for (const s of report.lowStock)
      list.push({
        id: `low-${s.productId}`,
        title: s.name,
        detail: `${stockText(s.sellable, s)} left · reorder at ${stockText(s.reorderLevel, s)}`,
        badge: <Badge className="border-amber-200 bg-amber-50 text-amber-800">Low stock</Badge>,
        href: "/inventory/reorder",
      });
    for (const b of report.expiring) {
      const meta = EXPIRY_META[expiryBucket(b.daysLeft)];
      list.push({
        id: `exp-${b.batchId}`,
        title: b.name,
        detail: `Batch ${b.batchNumber} · ${stockText(b.quantity, b)}`,
        badge: <Badge className={meta.badge}>{expiryText(b.daysLeft)}</Badge>,
        href: `/inventory/batches?view=${expiryBucket(b.daysLeft)}`,
      });
    }
    return list.slice(0, limit);
  }, [report, limit]);

  return (
    <ChartCard title="Stock alerts" description="Reorder and FEFO priorities" footerLink={{ href: "/inventory/batches", label: "Batch register" }} bodyClassName="py-2">
      <CardState loading={loading || (!report && !error)} rows={5} error={error} onRetry={onRetry}>
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={r.href} className="flex items-start justify-between gap-3 py-2.5 hover:bg-surface/60">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-apptext-primary">{r.title}</span>
                    <span className="block truncate text-xs text-apptext-secondary">{r.detail}</span>
                  </span>
                  <span className="shrink-0">{r.badge}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-sm text-apptext-secondary">No stock alerts. Every product is above reorder level and nothing expires within 90 days.</p>
        )}
      </CardState>
    </ChartCard>
  );
}
