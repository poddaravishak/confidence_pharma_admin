"use client";

import React from "react";
import Link from "next/link";
import { ShoppingCart, Truck } from "lucide-react";
import { ORDER_STATUS_META } from "@/lib/orders";
import { formatDateTime } from "@/lib/inventory";
import { useOrdersQuery } from "@/lib/api/ordersApi";
import { LIVE_POLL_MS } from "@/lib/api/analyticsApi";
import { apiErrorMessage } from "@/lib/api/types";
import { Badge } from "@/components/ui";
import { CardState, ChartCard } from "@/components/analytics/primitives";
import { taka } from "@/components/analytics/format";

/** Latest orders from the server, newest first. */
export function RecentOrders({ limit = 7 }: { limit?: number }) {
  const { data, isLoading, error, refetch } = useOrdersQuery(
    { page: 1, limit, sort: "createdAt", order: "desc" },
    { pollingInterval: LIVE_POLL_MS, skipPollingIfUnfocused: true }
  );
  const rows = data?.items ?? [];

  return (
    <ChartCard title="Recent orders" description="Newest first, live" footerLink={{ href: "/orders", label: "All orders" }} bodyClassName="px-0 py-0 sm:px-0">
      <div className={rows.length || isLoading || error ? "" : "px-5"}>
        <CardState
          loading={isLoading}
          error={error ? apiErrorMessage(error, "Could not load orders.") : null}
          onRetry={refetch}
          empty={!rows.length}
          emptyText="No orders yet."
          emptyIcon={ShoppingCart}
          rows={limit}
        >
          <ul className="divide-y divide-slate-100">
            {rows.map((o) => {
              const meta = ORDER_STATUS_META[o.orderStatus];
              const items = o.items ?? [];
              const delivered = items.reduce((n, l) => n + (l.deliveredQuantity ?? 0), 0);
              const ordered = items.reduce((n, l) => n + l.quantity, 0);
              return (
                <li key={o.id}>
                  <Link href={`/orders/${o.id}`} className="flex items-start gap-3 px-4 py-3 transition hover:bg-surface/70 sm:px-5">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-mono text-xs font-semibold text-brand-primary">{o.orderNumber}</span>
                        {meta && <Badge className={meta.badge}>{meta.label}</Badge>}
                      </span>
                      <span className="mt-0.5 block truncate text-sm font-medium text-apptext-primary">{o.customerName}</span>
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-apptext-secondary">
                        <span>{formatDateTime(o.createdAt)}</span>
                        {o.assignedRider && (
                          <span className="inline-flex items-center gap-1">
                            <Truck className="size-3" aria-hidden />
                            {o.assignedRider.name}
                          </span>
                        )}
                        {o.orderStatus === "PARTIALLY_DELIVERED" && ordered > 0 && (
                          <span className="tabular-nums">
                            {delivered} of {ordered} packs accepted
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-apptext-primary">{taka(o.grandTotal)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </CardState>
      </div>
    </ChartCard>
  );
}
