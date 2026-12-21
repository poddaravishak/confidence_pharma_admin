"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight, ClipboardCheck, MapPin, Navigation, Phone, RefreshCw, Snowflake, Truck, Warehouse } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { isClosedStatus, ORDER_STATUS_META } from "@/lib/orders";
import { useRiderReturnsQuery, useRiderStartRunMutation, useRiderVerifyLoadMutation } from "@/lib/api/ordersApi";
import { Badge, btn } from "@/components/ui";
import { RUN_STATUS_META } from "@/components/delivery/shared";
import { useRiderData } from "@/components/rider/RiderShell";

export default function RiderTodayPage() {
  const { rider, activeRun: run, stops, isAdminView, refetchRun } = useRiderData();
  const returnsQ = useRiderReturnsQuery(isAdminView ? rider.id : undefined);
  const [verifyLoad, { isLoading: verifying }] = useRiderVerifyLoadMutation();
  const [startRun, { isLoading: starting }] = useRiderStartRunMutation();
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const open = stops.filter((o) => !isClosedStatus(o.orderStatus));
  const done = stops.length - open.length;
  const toCollect = open.reduce((s, o) => s + (o.paymentMethod.includes("CREDIT") ? 0 : o.dueAmount || o.grandTotal), 0);
  const custodyPacks = (returnsQ.data ?? []).reduce((sum, r) => {
    const lines = (r.lines as Array<{ quantity?: number }> | undefined) ?? [];
    return sum + lines.reduce((n, l) => n + Number(l.quantity ?? 0), 0);
  }, 0);

  const allLines = stops.flatMap((o) => o.items.map((l) => ({ o, l })));
  const allTicked = allLines.length > 0 && allLines.every(({ l }) => ticked[l.id]);
  const busy = verifying || starting;

  const confirmPickup = async () => {
    if (!run || busy) return;
    setError(null);
    try {
      await verifyLoad({ runId: run.id, riderId: isAdminView ? rider.id : undefined }).unwrap();
      await startRun({ runId: run.id, riderId: isAdminView ? rider.id : undefined }).unwrap();
      refetchRun();
    } catch {
      setError("Could not confirm pickup. Please try again.");
    }
  };

  const mapHref = (s: (typeof stops)[number]) =>
    s.latitude && s.longitude
      ? `https://www.google.com/maps/search/?api=1&query=${s.latitude},${s.longitude}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address || s.customerName)}`;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-apptext-primary">Today&apos;s deliveries</h1>
        <button onClick={refetchRun} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand-primary hover:bg-brand-light/50">
          <RefreshCw className="size-3.5" aria-hidden /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Tile label="Stops left" value={`${open.length}`} hint={`${done} done`} />
        <Tile label="To collect" value={formatCurrency(toCollect)} hint="Cash / MFS" />
        <Tile label="Cash in hand" value={formatCurrency(rider.cashInHand)} hint="Hand over at hub" tone="amber" />
        <Tile label="Returns with you" value={`${custodyPacks} pack${custodyPacks === 1 ? "" : "s"}`} hint="Bring back to hub" tone="teal" />
      </div>

      {!run && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
          <Truck className="mx-auto size-10 text-slate-300" aria-hidden />
          <p className="mt-2 font-semibold text-apptext-primary">No run assigned yet</p>
          <p className="text-sm text-apptext-secondary">Dispatch will assign your next delivery run. Tap Refresh to check again.</p>
        </div>
      )}

      {run && (
        <div className="flex items-center justify-between rounded-xl bg-white px-4 py-3 shadow-sm">
          <div>
            <p className="font-mono text-sm font-semibold text-apptext-primary">{run.runNumber}</p>
            <p className="text-xs text-apptext-secondary">{stops.length} stop(s)</p>
          </div>
          <Badge className={RUN_STATUS_META[run.status].badge}>{RUN_STATUS_META[run.status].label}</Badge>
        </div>
      )}

      {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {/* Loading: confirm pickup before leaving the warehouse */}
      {run?.status === "LOADING" && (
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="flex items-center gap-2 font-semibold text-apptext-primary">
            <ClipboardCheck className="size-5 text-brand-blue" aria-hidden /> Check &amp; confirm pickup
          </h2>
          <p className="mb-3 text-sm text-apptext-secondary">Tick each medicine as you pick it up from the warehouse.</p>
          <div className="space-y-3">
            {stops.map((o, i) => (
              <div key={o.id} className="rounded-xl border border-slate-200">
                <p className="border-b border-slate-100 px-3 py-2 text-sm font-medium text-apptext-primary">
                  Stop {i + 1} · {o.customerName}
                </p>
                <ul>
                  {o.items.map((l) => (
                    <li key={l.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-3">
                        <input
                          type="checkbox"
                          checked={!!ticked[l.id]}
                          onChange={(e) => setTicked((t) => ({ ...t, [l.id]: e.target.checked }))}
                          className="size-6 accent-brand-primary"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-apptext-primary">
                            {l.quantity} × {l.productName}
                          </span>
                          <span className="block truncate font-mono text-xs text-apptext-secondary">{l.packSizeName}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <button
            disabled={!allTicked || busy}
            onClick={() => void confirmPickup()}
            className={cn(btn.primary, "mt-4 w-full py-3 text-base")}
          >
            <Truck className="size-5" aria-hidden />
            {busy ? "Confirming…" : "Confirm pick up & start run"}
          </button>
        </section>
      )}

      {/* Stops */}
      {run && run.status !== "LOADING" && (
        <ol className="space-y-3">
          {stops.map((o, i) => {
            const closed = isClosedStatus(o.orderStatus);
            const next = !closed && open[0]?.id === o.id;
            const collectAmt = o.dueAmount || o.grandTotal;
            return (
              <li key={o.id} className={cn("overflow-hidden rounded-2xl bg-white shadow-sm", next && "ring-2 ring-brand-blue")}>
                <Link href={`/rider/stop/${o.id}`} className="flex items-start gap-3 p-4">
                  <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold", closed ? "bg-emerald-100 text-emerald-700" : next ? "bg-brand-blue text-white" : "bg-slate-100 text-slate-600")}>
                    {closed ? <CheckCircle2 className="size-5" aria-hidden /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    {next && <span className="text-[11px] font-semibold uppercase tracking-wide text-brand-blue">Next stop</span>}
                    <span className="block font-semibold text-apptext-primary">{o.customerName}</span>
                    <span className="block font-mono text-[11px] text-slate-400">{o.orderNumber}</span>
                    <span className="flex items-start gap-1 text-xs text-apptext-secondary">
                      <MapPin className="mt-px size-3 shrink-0" aria-hidden /> {o.address || "—"}
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge className={ORDER_STATUS_META[o.orderStatus].badge}>{ORDER_STATUS_META[o.orderStatus].label}</Badge>
                      {o.deliveryType === "COLD_CHAIN" && (
                        <Badge className="border-sky-200 bg-sky-50 text-sky-700">
                          <Snowflake className="size-3" aria-hidden /> Cold
                        </Badge>
                      )}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block font-bold tabular-nums text-apptext-primary">{formatCurrency(closed ? o.grandTotal : collectAmt)}</span>
                    <span className="block text-[11px] text-apptext-secondary">{o.paymentMethod.includes("CREDIT") ? "Credit" : closed ? "Billed" : "Collect"}</span>
                    <ChevronRight className="ml-auto mt-1 size-4 text-slate-300" aria-hidden />
                  </span>
                </Link>
                {next && (
                  <div className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100">
                    <a href={`tel:${o.phone}`} className="flex items-center justify-center gap-2 bg-white py-3 text-sm font-medium text-apptext-primary">
                      <Phone className="size-4 text-brand-blue" aria-hidden /> Call
                    </a>
                    <a href={mapHref(o)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 bg-white py-3 text-sm font-medium text-apptext-primary">
                      <Navigation className="size-4 text-brand-blue" aria-hidden /> Navigate
                    </a>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {(run?.status === "RETURNING" || rider.cashInHand > 0) && (
        <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4">
          <p className="flex items-center gap-2 font-semibold text-sky-900">
            <Warehouse className="size-5" aria-hidden /> Ready to hand over cash?
          </p>
          <p className="mt-1 text-sm text-sky-800">
            Hand over <strong>{formatCurrency(rider.cashInHand)}</strong> cash to the admin desk and log it so the admin can confirm receipt.
          </p>
          <Link href="/rider/cash" className={cn(btn.primary, "mt-3 w-full")}>
            Open Cash &amp; handover
          </Link>
        </section>
      )}
    </div>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: "amber" | "teal" }) {
  return (
    <div className={cn("rounded-2xl p-3.5 shadow-sm", tone === "amber" ? "bg-amber-50" : tone === "teal" ? "bg-teal-50" : "bg-white")}>
      <p className="text-xs text-apptext-secondary">{label}</p>
      <p className="mt-0.5 text-lg font-bold tabular-nums text-apptext-primary">{value}</p>
      <p className="text-[11px] text-apptext-secondary">{hint}</p>
    </div>
  );
}
