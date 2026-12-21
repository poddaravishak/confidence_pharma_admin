"use client";

import React, { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, MapPin, MessageCircle, Navigation, Phone, RotateCcw, Snowflake, StickyNote, XCircle } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { isClosedStatus, ORDER_STATUS_META } from "@/lib/orders";
import { useRiderDeliverOrderMutation } from "@/lib/api/ordersApi";
import { apiErrorMessage } from "@/lib/api/types";
import { Badge, btn, Field, inputClass } from "@/components/ui";
import { FormSelect } from "@/components/ui/select";
import { whatsappUrl } from "@/components/delivery/shared";
import { useRiderData } from "@/components/rider/RiderShell";

type Kind = "FULL" | "PARTIAL" | "FAILED";
type PayMethod = "CASH" | "BKASH" | "NAGAD" | "BANK" | "CREDIT";

export default function RiderStopPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = use(params);
  const { rider, activeRun: run, stops, isAdminView, refetchRun } = useRiderData();
  const [deliverOrder, { isLoading: saving }] = useRiderDeliverOrderMutation();

  const stop = stops.find((s) => s.id === orderId);
  const [mode, setMode] = useState<Kind | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PayMethod>("CASH");
  const [amount, setAmount] = useState<string>("");
  const [receivedBy, setReceivedBy] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [failureReason, setFailureReason] = useState("");
  const [note, setNote] = useState("");
  const [accepted, setAccepted] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [doneKind, setDoneKind] = useState<Kind | null>(null);

  if (!stop) {
    return (
      <div className="rounded-2xl bg-white p-6 text-center">
        <p className="font-semibold text-apptext-primary">This stop isn&apos;t on your active run.</p>
        <Link href="/rider" className="mt-2 inline-block text-sm font-medium text-brand-primary underline">
          Back to today
        </Link>
      </div>
    );
  }

  const closed = isClosedStatus(stop.orderStatus);
  const canRecord = !closed && run?.status === "IN_PROGRESS";
  const toCollect = stop.dueAmount || stop.grandTotal;
  const mapHref =
    stop.latitude && stop.longitude
      ? `https://www.google.com/maps/search/?api=1&query=${stop.latitude},${stop.longitude}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stop.address || stop.customerName)}`;

  const openMode = (k: Kind) => {
    setError(null);
    setMode(k);
    setAmount(k === "FAILED" ? "0" : String(stop.paymentMethod.includes("CREDIT") ? 0 : toCollect));
    setPaymentMethod(stop.paymentMethod.includes("CREDIT") ? "CREDIT" : "CASH");
    if (k === "PARTIAL") {
      const init: Record<string, number> = {};
      for (const l of stop.items) init[l.id] = l.quantity;
      setAccepted(init);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mode || saving) return;
    setError(null);
    const collected = Math.max(0, Number(amount) || 0);
    if (mode === "FAILED" && !failureReason.trim()) {
      return setError("Please enter a reason why delivery failed.");
    }
    try {
      await deliverOrder({
        orderId: stop.id,
        riderId: isAdminView ? rider.id : undefined,
        body: {
          kind: mode,
          ...(mode === "PARTIAL"
            ? {
                lines: stop.items.map((l) => ({
                  orderItemId: l.id,
                  accepted: Math.max(0, Math.min(l.quantity, Number(accepted[l.id] ?? l.quantity))),
                })),
              }
            : {}),
          ...(mode === "FAILED" ? { failureReason: failureReason.trim() } : {}),
          payment: { method: paymentMethod, amount: mode === "FAILED" ? 0 : collected },
          proof: {
            method: otpCode.trim() ? "OTP" : "SIGNATURE",
            receivedBy: receivedBy.trim() || undefined,
            otpCode: otpCode.trim() || undefined,
          },
          note: note.trim() || undefined,
        },
      }).unwrap();
      setDoneKind(mode);
      refetchRun();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not save delivery confirmation."));
    }
  };

  if (doneKind) {
    const tone = doneKind === "FULL" ? "emerald" : doneKind === "PARTIAL" ? "teal" : "rose";
    return (
      <div className="space-y-4">
        <div className={cn("rounded-2xl p-6 text-center", tone === "emerald" ? "bg-emerald-50" : tone === "teal" ? "bg-teal-50" : "bg-rose-50")}>
          {doneKind === "FAILED" ? <XCircle className="mx-auto size-12 text-rose-500" aria-hidden /> : <CheckCircle2 className={cn("mx-auto size-12", tone === "emerald" ? "text-emerald-500" : "text-teal-500")} aria-hidden />}
          <p className="mt-2 text-lg font-bold text-apptext-primary">
            {doneKind === "FULL" ? "Delivery confirmed!" : doneKind === "PARTIAL" ? "Partial delivery saved" : "Delivery marked failed"}
          </p>
          <p className="text-sm text-apptext-secondary">{stop.customerName}</p>
          {doneKind !== "FAILED" && (Number(amount) || 0) > 0 && (
            <p className="mt-3 text-2xl font-bold tabular-nums text-apptext-primary">
              {formatCurrency(Number(amount) || 0)}
              <span className="ml-1.5 text-sm font-medium text-apptext-secondary">{paymentMethod}</span>
            </p>
          )}
        </div>
        <Link href="/rider" className={cn(btn.primary, "w-full py-3 text-base")}>
          Back to today&apos;s run
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Link href="/rider" className="inline-flex items-center gap-1 text-sm font-medium text-brand-primary">
        <ArrowLeft className="size-4" aria-hidden /> Today&apos;s run
      </Link>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs text-apptext-secondary">{stop.orderNumber}</p>
            <h1 className="text-lg font-bold text-apptext-primary">{stop.customerName}</h1>
          </div>
          <Badge className={ORDER_STATUS_META[stop.orderStatus].badge}>{ORDER_STATUS_META[stop.orderStatus].label}</Badge>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-sm text-apptext-secondary">
          <MapPin className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden />
          <span>
            {stop.address || "—"}
            {stop.landmark && <span className="block text-xs">Landmark: {stop.landmark}</span>}
          </span>
        </p>
        {stop.notes && (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">
            <StickyNote className="mt-0.5 size-4 shrink-0" aria-hidden /> {stop.notes}
          </p>
        )}
        {stop.deliveryType === "COLD_CHAIN" && (
          <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-sky-50 p-2.5 text-sm text-sky-800">
            <Snowflake className="size-4" aria-hidden /> Cold chain. Check the ice packs before handing over.
          </p>
        )}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <a href={`tel:${stop.phone}`} className={cn(btn.secondary, "flex-col gap-1 py-2.5 text-xs")}>
            <Phone className="size-5 text-brand-blue" aria-hidden /> Call
          </a>
          <a href={whatsappUrl(stop.phone, `Assalamu alaikum, I'm ${rider.name} from Confidence Pharma with order ${stop.orderNumber}.`)} target="_blank" rel="noreferrer" className={cn(btn.secondary, "flex-col gap-1 py-2.5 text-xs")}>
            <MessageCircle className="size-5 text-emerald-600" aria-hidden /> WhatsApp
          </a>
          <a href={mapHref} target="_blank" rel="noreferrer" className={cn(btn.secondary, "flex-col gap-1 py-2.5 text-xs")}>
            <Navigation className="size-5 text-brand-blue" aria-hidden /> Map
          </a>
        </div>
      </section>

      {!mode && (
        <>
          <section className="rounded-2xl bg-white shadow-sm">
            <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-apptext-primary">Items ({stop.items.length})</h2>
            <ul className="divide-y divide-slate-100">
              {stop.items.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-apptext-primary">{l.productName}</span>
                    <span className="block text-xs text-apptext-secondary">
                      {l.packSizeName} · {formatCurrency(l.unitPrice)}
                    </span>
                  </span>
                  <span className="text-lg font-bold tabular-nums text-apptext-primary">× {l.quantity}</span>
                </li>
              ))}
            </ul>
            <div className="flex items-baseline justify-between border-t border-slate-100 px-4 py-3">
              <span className="text-sm text-apptext-secondary">{closed ? "Billed" : stop.paymentMethod.includes("CREDIT") ? "On credit · nothing to collect" : "Collect"}</span>
              <span className="text-2xl font-bold tabular-nums text-apptext-primary">{formatCurrency(closed ? stop.grandTotal : toCollect)}</span>
            </div>
          </section>

          {canRecord ? (
            <div className="space-y-2">
              <button onClick={() => openMode("FULL")} className={cn(btn.success, "w-full py-3.5 text-base")}>
                <CheckCircle2 className="size-5" aria-hidden /> Confirm delivered in full
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => openMode("PARTIAL")} className={cn(btn.secondary, "border-teal-300 py-3.5 text-base text-teal-800")}>
                  <RotateCcw className="size-5" aria-hidden /> Partial
                </button>
                <button onClick={() => openMode("FAILED")} className={cn(btn.secondary, "border-rose-300 py-3.5 text-base text-rose-700")}>
                  <XCircle className="size-5" aria-hidden /> Failed
                </button>
              </div>
            </div>
          ) : (
            <p className="rounded-xl bg-slate-100 p-3 text-center text-sm text-apptext-secondary">
              {closed ? "This stop is closed." : "Confirm pickup & start the run from Today before recording deliveries."}
            </p>
          )}
        </>
      )}

      {mode && (
        <form onSubmit={(e) => void submit(e)} className="space-y-4 rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-apptext-primary">
            {mode === "FULL" ? "Confirm full delivery" : mode === "PARTIAL" ? "Confirm partial delivery" : "Mark delivery failed"}
          </h2>

          {mode === "PARTIAL" && (
            <div className="space-y-2">
              <p className="text-xs text-apptext-secondary">Enter accepted quantity per item:</p>
              {stop.items.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                  <span className="min-w-0 truncate">{l.productName} (max {l.quantity})</span>
                  <input
                    type="number"
                    min={0}
                    max={l.quantity}
                    className={cn(inputClass, "w-20 text-center tabular-nums")}
                    value={accepted[l.id] ?? l.quantity}
                    onChange={(e) => setAccepted((prev) => ({ ...prev, [l.id]: Number(e.target.value) }))}
                  />
                </div>
              ))}
            </div>
          )}

          {mode !== "FAILED" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Payment method">
                  {(id) => (
                    <FormSelect id={id} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PayMethod)} className={inputClass}>
                      <option value="CASH">Cash</option>
                      <option value="BKASH">bKash</option>
                      <option value="NAGAD">Nagad</option>
                      <option value="BANK">Bank</option>
                      <option value="CREDIT">Credit (due)</option>
                    </FormSelect>
                  )}
                </Field>
                <Field label="Amount collected (৳)">
                  {(id) => (
                    <input
                      id={id}
                      type="number"
                      min={0}
                      step="0.01"
                      className={cn(inputClass, "tabular-nums")}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Received by" hint="Optional">
                  {(id) => <input id={id} className={inputClass} value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} placeholder="Customer name" />}
                </Field>
                <Field label="Delivery OTP" hint="Optional">
                  {(id) => <input id={id} className={cn(inputClass, "font-mono")} value={otpCode} onChange={(e) => setOtpCode(e.target.value)} placeholder="4-digit OTP" />}
                </Field>
              </div>
            </>
          )}

          {mode === "FAILED" && (
            <Field label="Failure reason">
              {(id) => <input id={id} required className={inputClass} value={failureReason} onChange={(e) => setFailureReason(e.target.value)} placeholder="e.g. Shop closed, phone switched off" />}
            </Field>
          )}

          <Field label="Note" hint="Optional">
            {(id) => <textarea id={id} rows={2} className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Any remarks…" />}
          </Field>

          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setMode(null)} className={btn.secondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={mode === "FAILED" ? btn.danger : btn.success}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
