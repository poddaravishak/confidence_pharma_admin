"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, Boxes, CircleSlash, Clock, PackageX } from "lucide-react";
import { cn } from "@/lib/utils";
import type { InventoryReport } from "@/lib/api/analyticsApi";
import { CardState, ChartCard, MiniStat } from "@/components/analytics/primitives";
import { num, takaCompact } from "@/components/analytics/format";

export const EXPIRY_WINDOWS = [
  { id: "UNDER_30", label: "≤ 30 days", tone: "critical" as const, bar: "bg-rose-500", text: "text-rose-700" },
  { id: "UNDER_60", label: "31–60 days", tone: "warning" as const, bar: "bg-amber-500", text: "text-amber-700" },
  { id: "UNDER_90", label: "61–90 days", tone: "warning" as const, bar: "bg-yellow-400", text: "text-yellow-800" },
] as const;

/** Live stock figures across every warehouse (from GET /analytics/inventory). */
export function InventoryHealth({
  report: h,
  loading,
  error,
  onRetry,
}: {
  report?: InventoryReport;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const expiringValue = h ? EXPIRY_WINDOWS.reduce((n, w) => n + h.expiry[w.id].value, 0) : 0;

  return (
    <ChartCard
      title="Inventory health"
      description={h ? `${h.skus} active products across all warehouses` : "Stock across all warehouses"}
      footerLink={{ href: "/inventory", label: "Inventory overview" }}
    >
      <CardState loading={loading || (!h && !error)} rows={5} error={error} onRetry={onRetry}>
        {h && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <MiniStat label="Stock value at cost" value={takaCompact(h.value)} icon={Boxes} />
              <MiniStat
                label="Low or out of stock"
                value={num(h.lowCount + h.outCount)}
                hint={`${h.outCount} out · ${h.lowCount} low`}
                tone={h.outCount ? "critical" : h.lowCount ? "warning" : "good"}
                icon={AlertTriangle}
              />
              <MiniStat label="Expired on shelf" value={takaCompact(h.expiredValue)} tone={h.expiredValue > 0 ? "critical" : "default"} icon={PackageX} />
              <MiniStat label="On hold (QC)" value={takaCompact(h.holdValue)} icon={CircleSlash} />
            </div>

            <div className="mt-4">
              <div className="mb-2 flex items-baseline justify-between text-sm">
                <span className="font-medium text-apptext-primary">Expiring soon</span>
                <span className="tabular-nums text-apptext-secondary">{takaCompact(expiringValue)} at cost</span>
              </div>
              <ul className="space-y-2">
                {EXPIRY_WINDOWS.map((w) => {
                  const e = h.expiry[w.id];
                  const share = expiringValue ? (e.value / expiringValue) * 100 : 0;
                  return (
                    <li key={w.id}>
                      <Link
                        href={`/inventory/batches?view=${w.id}`}
                        className="block rounded-md text-sm hover:bg-surface"
                        title={`${w.label}: ${e.batches} batches, ${takaCompact(e.value)}`}
                      >
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn("flex items-center gap-1 whitespace-nowrap font-medium", w.text)}>
                            <Clock className="size-3.5" aria-hidden />
                            {w.label}
                          </span>
                          <span className="whitespace-nowrap text-xs tabular-nums text-apptext-secondary">
                            {e.batches} {e.batches === 1 ? "batch" : "batches"} · <span className="font-semibold text-apptext-primary">{takaCompact(e.value)}</span>
                          </span>
                        </span>
                        <span className="mt-1 block h-2 rounded-full bg-slate-100">
                          <span className={cn("block h-2 rounded-full", w.bar)} style={{ width: e.value ? `${Math.max(3, share)}%` : 0 }} />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </>
        )}
      </CardState>
    </ChartCard>
  );
}
