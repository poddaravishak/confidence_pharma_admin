"use client";

import React from "react";
import { PackageCheck } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { formatDateTime } from "@/lib/inventory";
import { RETURN_REASON_META, RETURN_SOURCE_META } from "@/lib/orders";
import { useRiderReturnsQuery } from "@/lib/api/ordersApi";
import { Badge } from "@/components/ui";
import { useRiderData } from "@/components/rider/RiderShell";
import type { ReturnReason, ReturnSource } from "@/lib/types";

export default function RiderReturnsPage() {
  const { rider, isAdminView } = useRiderData();
  const returnsQ = useRiderReturnsQuery(isAdminView ? rider.id : undefined);
  const custody = returnsQ.data ?? [];

  const packs = custody.reduce((sum, r) => {
    const lines = (r.lines as Array<{ quantity?: number }> | undefined) ?? [];
    return sum + lines.reduce((n, l) => n + Number(l.quantity ?? 0), 0);
  }, 0);

  return (
    <div className="space-y-5">
      <section>
        <h1 className="mb-1 text-lg font-bold text-apptext-primary">Goods with you</h1>
        <p className="mb-3 text-sm text-apptext-secondary">
          {packs > 0 ? `${packs} pack(s). Hand them to the store keeper at the end of the day.` : "Nothing to return right now."}
        </p>
        <div className="space-y-3">
          {custody.map((r) => {
            const source = (r.source as ReturnSource) || "PARTIAL_DELIVERY";
            const lines = (r.lines as Array<{ id?: string; orderItemId?: string; productName?: string; quantity?: number; reason?: ReturnReason }> | undefined) ?? [];
            return (
              <article key={String(r.id)} className="rounded-2xl bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-apptext-secondary">{String(r.returnNumber ?? "")}</p>
                    <p className="font-semibold text-apptext-primary">{String(r.customerName ?? "")}</p>
                  </div>
                  <Badge className={RETURN_SOURCE_META[source]?.badge ?? ""}>{RETURN_SOURCE_META[source]?.label ?? source}</Badge>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {lines.map((l, idx) => (
                    <li key={l.orderItemId ?? l.id ?? idx} className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="block font-medium text-amber-900">{l.productName}</span>
                        <span className="block text-xs text-amber-800">{RETURN_REASON_META[l.reason ?? "OTHER"]?.label ?? "Other"}</span>
                      </span>
                      <span className="text-lg font-bold tabular-nums text-amber-900">× {l.quantity ?? 0}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-apptext-secondary">
                  {r.createdAt ? formatDateTime(String(r.createdAt)) : ""} · value {formatCurrency(Number(r.totalValue ?? 0))}
                </p>
              </article>
            );
          })}
          {custody.length === 0 && (
            <div className="rounded-2xl bg-white p-6 text-center">
              <PackageCheck className="mx-auto size-10 text-emerald-400" aria-hidden />
              <p className="mt-2 text-sm text-apptext-secondary">You&apos;re not carrying any returned goods.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
