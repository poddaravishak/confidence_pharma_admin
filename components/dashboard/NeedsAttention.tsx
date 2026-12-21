"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import {
  Bike,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  MessageSquare,
  PackageSearch,
  PackageX,
  RotateCcw,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Truck,
  UserCheck,
} from "lucide-react";
import { PermissionModule } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { DashboardSummary } from "@/lib/api/analyticsApi";
import { CardState, ChartCard } from "@/components/analytics/primitives";
import { taka } from "@/components/analytics/format";

interface Task {
  id: string;
  module: PermissionModule;
  icon: React.ElementType;
  tone: string;
  count: number;
  /** Phrase that follows the count, e.g. "orders waiting for confirmation". */
  title: string;
  detail: string;
  href: string;
  /** Higher sorts first. */
  priority: number;
}

const firstNames = (names: string[]) => names.map((n) => n.split(" (")[0]).join(", ");

/** Today's to-do list from live server counts, filtered to what the role can act on. */
export function NeedsAttention({
  summary,
  can,
  loading,
  error,
  onRetry,
}: {
  summary?: DashboardSummary;
  can: (module: PermissionModule) => boolean;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const tasks = useMemo(() => {
    if (!summary) return [];
    const q = summary.queues;
    const placed = summary.pipeline.PLACED ?? { count: 0, value: 0 };
    const packed = summary.pipeline.PACKED ?? { count: 0, value: 0 };
    const list: Task[] = [];
    if (q.kyc.count)
      list.push({
        id: "kyc",
        module: "customers",
        icon: UserCheck,
        tone: "bg-amber-50 text-amber-700",
        count: q.kyc.count,
        title: `KYC ${q.kyc.count === 1 ? "application" : "applications"} to review`,
        detail: firstNames(q.kyc.names) || "New customer sign-ups",
        href: "/customers",
        priority: 70,
      });
    if (placed.count)
      list.push({
        id: "confirm",
        module: "orders",
        icon: ShoppingCart,
        tone: "bg-brand-light text-brand-primary",
        count: placed.count,
        title: `${placed.count === 1 ? "order" : "orders"} waiting for confirmation`,
        detail: `${taka(placed.value)} in new orders`,
        href: "/orders?status=TO_CONFIRM",
        priority: 90,
      });
    if (packed.count)
      list.push({
        id: "dispatch",
        module: "delivery",
        icon: Truck,
        tone: "bg-brand-light text-brand-primary",
        count: packed.count,
        title: `packed ${packed.count === 1 ? "order" : "orders"} ready to dispatch`,
        detail: "Assign to a delivery run",
        href: "/delivery",
        priority: 60,
      });
    if (q.toInspect.count)
      list.push({
        id: "inspect",
        module: "returns",
        icon: ClipboardCheck,
        tone: "bg-violet-50 text-violet-700",
        count: q.toInspect.count,
        title: `${q.toInspect.count === 1 ? "return" : "returns"} awaiting inspection`,
        detail: `${taka(q.toInspect.value)} of goods in the returns bay`,
        href: "/returns",
        priority: 80,
      });
    if (q.rmas.count)
      list.push({
        id: "rma",
        module: "returns",
        icon: RotateCcw,
        tone: "bg-amber-50 text-amber-700",
        count: q.rmas.count,
        title: `customer return ${q.rmas.count === 1 ? "request" : "requests"} to approve`,
        detail: firstNames(q.rmas.names) || "Requested from the customer app",
        href: "/returns",
        priority: 75,
      });
    if (q.returnsInTransit)
      list.push({
        id: "transit",
        module: "delivery",
        icon: PackageSearch,
        tone: "bg-amber-50 text-amber-700",
        count: q.returnsInTransit,
        title: `${q.returnsInTransit === 1 ? "return" : "returns"} in rider custody`,
        detail: "Collect at end-of-day settlement",
        href: "/riders?tab=custody",
        priority: 50,
      });
    if (q.ridersWithCash.count)
      list.push({
        id: "settle",
        module: "delivery",
        icon: Bike,
        tone: "bg-amber-50 text-amber-700",
        count: q.ridersWithCash.count,
        title: `${q.ridersWithCash.count === 1 ? "rider" : "riders"} with cash to settle`,
        detail: `${taka(q.ridersWithCash.value)} in hand`,
        href: "/riders?tab=settlement",
        priority: 65,
      });
    if (q.pendingAdjustments.count)
      list.push({
        id: "adjust",
        module: "inventory",
        icon: ShieldAlert,
        tone: "bg-amber-50 text-amber-700",
        count: q.pendingAdjustments.count,
        title: `stock ${q.pendingAdjustments.count === 1 ? "adjustment needs" : "adjustments need"} approval`,
        detail: `${taka(q.pendingAdjustments.value)} cost impact`,
        href: "/inventory/adjustments?status=PENDING",
        priority: 72,
      });
    const reorder = q.reorder.out + q.reorder.low;
    if (reorder)
      list.push({
        id: "reorder",
        module: "inventory",
        icon: ShoppingBag,
        tone: "bg-rose-50 text-rose-700",
        count: reorder,
        title: "products at or below reorder level",
        detail: `${q.reorder.out} out of stock`,
        href: "/inventory/reorder",
        priority: 68,
      });
    if (q.expiredBatches)
      list.push({
        id: "expired",
        module: "inventory",
        icon: PackageX,
        tone: "bg-rose-50 text-rose-700",
        count: q.expiredBatches,
        title: `expired ${q.expiredBatches === 1 ? "batch" : "batches"} still on the shelf`,
        detail: "Quarantine and dispose",
        href: "/inventory/batches?view=EXPIRED",
        priority: 55,
      });
    if (q.unreadMessages)
      list.push({
        id: "messages",
        module: "messages",
        icon: MessageSquare,
        tone: "bg-sky-50 text-sky-700",
        count: q.unreadMessages,
        title: `unread customer ${q.unreadMessages === 1 ? "message" : "messages"}`,
        detail: "Reply from the inbox",
        href: "/messages",
        priority: 58,
      });
    return list.filter((t) => can(t.module)).sort((a, b) => b.priority - a.priority);
  }, [summary, can]);

  const total = tasks.reduce((n, t) => n + t.count, 0);

  return (
    <ChartCard
      title="Needs attention"
      description={loading ? "Checking every queue…" : tasks.length ? `${total} items across ${tasks.length} queues` : "Nothing waiting on you"}
      bodyClassName="px-2 py-2 sm:px-3"
    >
      <CardState loading={loading} rows={5} error={error} onRetry={onRetry}>
        {tasks.length ? (
          <ul className="space-y-0.5">
            {tasks.map((t) => {
              const Icon = t.icon;
              return (
                <li key={t.id}>
                  <Link
                    href={t.href}
                    className="group flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
                  >
                    <span className={cn("rounded-lg p-2", t.tone)}>
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-apptext-primary">
                        <span className="tabular-nums">{t.count}</span> {t.title}
                      </span>
                      <span className="block truncate text-xs text-apptext-secondary">{t.detail}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-slate-300 group-hover:text-brand-primary" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <CheckCircle2 className="size-8 text-emerald-600" aria-hidden />
            <p className="text-sm text-apptext-secondary">All queues are clear.</p>
          </div>
        )}
      </CardState>
    </ChartCard>
  );
}
