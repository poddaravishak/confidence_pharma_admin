"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Banknote,
  Bike,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  ExternalLink,
  Eye,
  FileText,
  History,
  Info,
  MapPin,
  PackageCheck,
  Phone,
  Play,
  RotateCcw,
  Route,
  Snowflake,
  Truck,
} from "lucide-react";
import { DeliveryPersonnel, DeliveryRun, Order, OrderStatus, ReturnRecord } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { formatDateTime } from "@/lib/inventory";
import { amountToCollect, isClosedStatus, ORDER_STATUS_META, RETURN_REASON_META, RETURN_SOURCE_META, RETURN_STATUS_META } from "@/lib/orders";
import { useDeliveryRulesQuery } from "@/lib/api/ordersApi";
import { OPS_TODAY } from "@/lib/db/operations-data";
import { useAppStore } from "@/lib/store/AppStore";
import { Badge, btn, Card, CardHeader, EmptyState, FilterPills, inputClass, Modal, PageHeader, SearchInput, StatCard, Tabs } from "@/components/ui";
import { FormSelect } from "@/components/ui/select";
import { DeliveryTypeTag, RIDER_STATUS, RiderAvatar, RUN_STATUS_META, VEHICLE_LABEL } from "@/components/delivery/shared";
import { DeliveryOutcomeForm } from "@/components/delivery/DeliveryOutcomeForm";
import { SettlementModal } from "@/components/delivery/SettlementModal";
import { ChallanModal, LoadSheetModal } from "@/components/delivery/Documents";
import { Pagination, usePagination } from "@/components/ui/pagination";

type Tab = "dispatch" | "runs" | "history" | "zones";

/** Rider tabs that used to live here now open in Rider management. */
const MOVED_TO_RIDERS: Record<string, string> = { custody: "custody", settlement: "settlement", riders: "riders" };

const PREPARING = ["PLACED", "CONFIRMED", "PROCESSING"];

const STEPS = [
  { n: 1, text: "Tick packed orders" },
  { n: 2, text: "Assign a rider" },
  { n: 3, text: "Verify load & start run" },
  { n: 4, text: "Record each stop" },
  { n: 5, text: "Settle rider in Rider management" },
];

export default function DeliveryPage() {
  return (
    <Suspense>
      <DeliveryBoardFromUrl />
    </Suspense>
  );
}

/** Remount when ?tab= changes (e.g. from a notification link). Old rider tabs redirect to /riders. */
function DeliveryBoardFromUrl() {
  const router = useRouter();
  const raw = useSearchParams().get("tab");
  const moved = raw ? MOVED_TO_RIDERS[raw] : undefined;

  useEffect(() => {
    if (moved) router.replace(`/riders?tab=${moved}`);
  }, [moved, router]);

  if (moved) return null;
  const tab: Tab = raw === "runs" || raw === "history" || raw === "zones" ? raw : "dispatch";
  return <DeliveryBoard key={tab} initialTab={tab} />;
}

function DeliveryBoard({ initialTab }: { initialTab: Tab }) {
  const { orders, runs, orderById, can } = useAppStore();
  const [tab, setTab] = useState<Tab>(initialTab);

  const ready = orders.filter((o) => o.orderStatus === "PACKED");
  const preparing = orders.filter((o) => PREPARING.includes(o.orderStatus));
  const activeRuns = runs.filter((r) => r.status !== "SETTLED");
  const historyOrders = useMemo(
    () =>
      orders
        .filter((o) => isClosedStatus(o.orderStatus))
        .sort((a, b) => (b.deliveredAt ?? b.timeline?.at(-1)?.at ?? b.createdAt).localeCompare(a.deliveredAt ?? a.timeline?.at(-1)?.at ?? a.createdAt)),
    [orders]
  );
  const openStops = activeRuns.flatMap((r) => r.orderIds).filter((id) => orderById[id] && !isClosedStatus(orderById[id].orderStatus)).length;
  const todayIssues = orders.filter(
    (o) => (o.orderStatus === "PARTIALLY_DELIVERED" || o.orderStatus === "FAILED_DELIVERY") && (o.timeline?.at(-1)?.at ?? "").slice(0, 10) >= OPS_TODAY
  ).length;

  const tabs: { id: Tab; label: string; count?: number; icon: React.ElementType }[] = [
    { id: "dispatch", label: "Dispatch", count: ready.length, icon: ClipboardList },
    { id: "runs", label: "Live runs", count: activeRuns.length, icon: Route },
    { id: "history", label: "History", count: historyOrders.length, icon: History },
    { id: "zones", label: "Zones & charges", icon: MapPin },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Delivery"
        description="Send packed orders out in runs and follow them on the road."
        actions={
          <Link href="/riders" className={btn.secondary}>
            <Bike className="size-4" aria-hidden /> Rider management
          </Link>
        }
      />

      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-xs text-apptext-secondary shadow-sm">
        {STEPS.map((s, i) => (
          <li key={s.n} className="flex items-center gap-2">
            <span className="flex size-5 items-center justify-center rounded-full bg-brand-light font-semibold text-brand-primary">{s.n}</span>
            <span className="text-apptext-primary">{s.text}</span>
            {i < STEPS.length - 1 && <span className="text-slate-300" aria-hidden>→</span>}
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Ready to dispatch" value={ready.length} hint={`${preparing.length} being prepared`} icon={PackageCheck} tone="violet" onClick={() => setTab("dispatch")} active={tab === "dispatch"} />
        <StatCard label="Live runs" value={activeRuns.length} hint={`${openStops} stop(s) open`} icon={Route} tone="blue" onClick={() => setTab("runs")} active={tab === "runs"} />
        <StatCard label="Partial / failed today" value={todayIssues} hint="Goods coming back with riders" icon={AlertTriangle} tone="rose" />
      </div>

      <Tabs value={tab} onChange={setTab} tabs={tabs} label="Delivery sections" />

      {tab === "dispatch" && <DispatchTab ready={ready} preparing={preparing} canCreate={can("delivery", "create")} />}
      {tab === "runs" && <RunsTab runs={activeRuns} />}
      {tab === "history" && <HistoryTab orders={historyOrders} />}
      {tab === "zones" && <ZonesTab />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dispatch                                                            */
/* ------------------------------------------------------------------ */

function DispatchTab({ ready, preparing, canCreate }: { ready: Order[]; preparing: Order[]; canCreate: boolean }) {
  const { riders, runs, createRun, settings } = useAppStore();
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [riderId, setRiderId] = useState("");
  const [challan, setChallan] = useState<Order | null>(null);

  const list = ready.filter((o) => `${o.orderNumber} ${o.customerName} ${o.address}`.toLowerCase().includes(query.toLowerCase()));
  const picked = ready.filter((o) => selected.includes(o.id));
  const pager = usePagination(list, { itemLabel: "orders", resetKey: [query] });
  const prepPager = usePagination(preparing, { itemLabel: "orders" });
  const cold = picked.some((o) => o.deliveryType === "COLD_CHAIN");
  const cash = picked.reduce((s, o) => s + (o.paymentMethod.includes("CREDIT") ? 0 : amountToCollect(o)), 0);

  const ranked = [...riders].sort((a, b) => {
    const rank = { AVAILABLE: 0, ON_DUTY: 1, ON_DELIVERY: 2, OFF_DUTY: 3 } as const;
    return rank[a.status] - rank[b.status] || a.currentAssignedOrdersCount - b.currentAssignedOrdersCount;
  });

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const confirm = () => {
    const run = createRun(riderId, selected);
    if (run) {
      setSelected([]);
      setAssigning(false);
      setRiderId("");
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader
          title="Packed and ready"
          description="Select the stops for one rider, then create a run. Stock is issued FEFO when the run is created."
          actions={<SearchInput value={query} onChange={setQuery} placeholder="Search orders" className="w-56" />}
        />
        {list.length === 0 ? (
          <EmptyState icon={PackageCheck} title="Nothing packed yet" description="Orders appear here once the warehouse marks them as packed." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {pager.items.map((o) => {
              const on = selected.includes(o.id);
              return (
                <li key={o.id} className={cn("flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-5", on && "bg-brand-light/30")}>
                  <label className="flex flex-1 cursor-pointer items-start gap-3">
                    <input type="checkbox" checked={on} onChange={() => toggle(o.id)} disabled={!canCreate} className="mt-1 size-4 accent-brand-primary" />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <Link href={`/orders/${o.id}`} className="font-mono text-sm font-medium text-brand-primary hover:underline">
                          {o.orderNumber}
                        </Link>
                        <DeliveryTypeTag type={o.deliveryType} />
                      </span>
                      <span className="block text-sm font-medium text-apptext-primary">{o.customerName}</span>
                      <span className="flex items-center gap-1 text-xs text-apptext-secondary">
                        <MapPin className="size-3" aria-hidden /> {o.address}
                      </span>
                    </span>
                  </label>
                  <div className="flex items-center justify-between gap-4 sm:justify-end">
                    <div className="text-right text-sm">
                      <p className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(o.grandTotal)}</p>
                      <p className="text-xs text-apptext-secondary">
                        {o.items.reduce((s, l) => s + l.quantity, 0)} pack(s) · {o.paymentMethod.includes("CREDIT") ? "Credit" : "COD"}
                      </p>
                    </div>
                    <button onClick={() => setChallan(o)} className={btn.small} aria-label={`Challan for ${o.orderNumber}`}>
                      <FileText className="size-3.5" aria-hidden /> Challan
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <Pagination {...pager.props} />
      </Card>

      <div className="space-y-5">
        <Card className="xl:sticky xl:top-20">
          <CardHeader title="New delivery run" />
          <div className="space-y-3 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-apptext-secondary">Stops selected</span>
              <span className="font-semibold tabular-nums">
                {picked.length} / {settings.delivery.maxStopsPerRun}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-apptext-secondary">Packs to load</span>
              <span className="font-semibold tabular-nums">{picked.reduce((s, o) => s + o.items.reduce((n, l) => n + l.quantity, 0), 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-apptext-secondary">Cash to collect</span>
              <span className="font-semibold tabular-nums">{formatCurrency(cash)}</span>
            </div>
            {cold && (
              <p className="flex items-start gap-2 rounded-lg bg-sky-50 p-2.5 text-xs text-sky-800">
                <Snowflake className="mt-px size-4 shrink-0" aria-hidden /> Includes cold-chain stops: send an insulated box with ice packs.
              </p>
            )}
            {picked.length > settings.delivery.maxStopsPerRun && <p className="text-xs text-rose-600">Too many stops for one run.</p>}
            <button
              onClick={() => setAssigning(true)}
              disabled={!canCreate || picked.length === 0 || picked.length > settings.delivery.maxStopsPerRun}
              className={cn(btn.primary, "w-full")}
            >
              <Truck className="size-4" aria-hidden /> Assign rider & create run
            </button>
          </div>
        </Card>

        <Card>
          <CardHeader title="Being prepared" description={`${preparing.length} order(s) not packed yet`} />
          <ul className="divide-y divide-slate-100">
            {prepPager.items.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <Link href={`/orders/${o.id}`} className="min-w-0">
                  <span className="block truncate font-medium text-apptext-primary">{o.customerName}</span>
                  <span className="font-mono text-xs text-apptext-secondary">{o.orderNumber}</span>
                </Link>
                <Badge className={ORDER_STATUS_META[o.orderStatus].badge}>{ORDER_STATUS_META[o.orderStatus].label}</Badge>
              </li>
            ))}
            {preparing.length === 0 && <li className="px-4 py-6 text-center text-sm text-apptext-secondary">All caught up.</li>}
          </ul>
          <Pagination {...prepPager.props} className="sm:flex-col sm:items-start sm:px-4" />
        </Card>
      </div>

      {assigning && (
        <Modal
          title="Assign a rider"
          subtitle={`${picked.length} stop(s) · ${formatCurrency(cash)} to collect`}
          onClose={() => setAssigning(false)}
          footer={
            <>
              <button onClick={() => setAssigning(false)} className={btn.secondary}>
                Cancel
              </button>
              <button onClick={confirm} disabled={!riderId} className={btn.primary}>
                Create run & issue stock
              </button>
            </>
          }
        >
          <fieldset className="space-y-2">
            <legend className="sr-only">Choose a rider</legend>
            {ranked.map((r, i) => {
              const st = RIDER_STATUS[r.status];
              const off = r.status === "OFF_DUTY";
              const busy = runs.some((x) => x.riderId === r.id && x.status !== "SETTLED");
              return (
                <label
                  key={r.id}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border p-3 transition",
                    off ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                    riderId === r.id ? "border-brand-primary bg-brand-light/30 ring-1 ring-brand-primary" : "border-slate-200 hover:bg-slate-50"
                  )}
                >
                  <input type="radio" name="rider" checked={riderId === r.id} disabled={off} onChange={() => setRiderId(r.id)} className="size-4 accent-brand-primary" />
                  <RiderAvatar name={r.name} className="size-9 text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm font-medium text-apptext-primary">
                      {r.name}
                      {i === 0 && !off && <span className="rounded-full bg-emerald-50 px-1.5 text-[11px] font-medium text-emerald-700">Suggested</span>}
                    </span>
                    <span className="block text-xs text-apptext-secondary">
                      {VEHICLE_LABEL[r.vehicleType]} · {r.vehiclePlateNo}
                    </span>
                  </span>
                  <span className="text-right text-xs">
                    <span className={cn("flex items-center justify-end gap-1 font-medium", st.text)}>
                      <span className={cn("size-1.5 rounded-full", st.dot)} /> {st.label}
                    </span>
                    {busy && <span className="text-slate-500">Has an open run</span>}
                    {r.cashInHand > 0 && <span className="block text-amber-700">{formatCurrency(r.cashInHand)} in hand</span>}
                  </span>
                </label>
              );
            })}
          </fieldset>
        </Modal>
      )}
      {challan && <ChallanModal order={challan} onClose={() => setChallan(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Live runs                                                           */
/* ------------------------------------------------------------------ */

function RunsTab({ runs }: { runs: DeliveryRun[] }) {
  const { orderById, riderById, returns, verifyRunLoad, startRun, can } = useAppStore();
  const [loadSheet, setLoadSheet] = useState<DeliveryRun | null>(null);
  const [detailsFor, setDetailsFor] = useState<DeliveryRun | null>(null);
  const [recordFor, setRecordFor] = useState<Order | null>(null);
  const [settleFor, setSettleFor] = useState<DeliveryPersonnel | null>(null);
  const runPager = usePagination(runs, { itemLabel: "runs" });

  if (runs.length === 0)
    return (
      <Card>
        <EmptyState icon={Route} title="No runs on the road" description="Create a run from the Dispatch tab." />
      </Card>
    );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {runPager.items.map((run) => {
        const rider = riderById[run.riderId];
        const stops = run.orderIds.map((id) => orderById[id]).filter(Boolean);
        const done = stops.filter((o) => isClosedStatus(o.orderStatus)).length;
        const custody = returns.filter((r) => r.runId === run.id && r.status === "IN_TRANSIT");
        const collected = stops.reduce((s, o) => s + (o.deliveryProof?.paymentMethod === "CASH" ? o.deliveryProof.amountCollected : 0), 0);
        const pct = stops.length ? Math.round((done / stops.length) * 100) : 0;
        return (
          <Card key={run.id} className="flex flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4">
              <div className="flex items-center gap-3">
                <RiderAvatar name={rider?.name ?? "?"} />
                <div>
                  <p className="font-semibold text-apptext-primary">{rider?.name}</p>
                  <p className="font-mono text-xs text-apptext-secondary">
                    {run.runNumber} · {VEHICLE_LABEL[rider?.vehicleType ?? "MOTORBIKE"]}
                  </p>
                </div>
              </div>
              <Badge className={RUN_STATUS_META[run.status].badge}>{RUN_STATUS_META[run.status].label}</Badge>
            </div>

            <div className="space-y-1.5 px-4 pt-3">
              <div className="flex justify-between text-xs text-apptext-secondary">
                <span>
                  {done} of {stops.length} stops done
                </span>
                <span>{run.startedAt ? `Started ${formatDateTime(run.startedAt)}` : "Not started"}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-brand-green transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>

            <ol className="flex-1 space-y-2 p-4">
              {stops.map((o, i) => {
                const meta = ORDER_STATUS_META[o.orderStatus];
                const open = !isClosedStatus(o.orderStatus);
                const returned = o.items.reduce((s, l) => s + (l.returnedQuantity ?? 0), 0);
                return (
                  <li key={o.id} className="flex items-start gap-3 rounded-lg border border-slate-100 p-2.5 transition hover:border-slate-200 hover:bg-surface/60">
                    <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold", open ? "bg-slate-100 text-slate-600" : "bg-emerald-100 text-emerald-700")}>
                      {open ? i + 1 : <CheckCircle2 className="size-4" aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link href={`/orders/${o.id}`} className="block truncate text-sm font-medium text-apptext-primary hover:text-brand-primary hover:underline">
                        {o.customerName}
                      </Link>
                      <p className="text-xs text-apptext-secondary">
                        <span className="font-mono">{o.orderNumber}</span> · {formatCurrency(o.grandTotal)}
                        {o.originalGrandTotal && <span className="ml-1 text-slate-400 line-through">{formatCurrency(o.originalGrandTotal)}</span>}
                        {returned > 0 && <span className="ml-1 text-teal-700">· {returned} returning</span>}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge className={meta.badge}>{meta.label}</Badge>
                      <div className="flex items-center gap-2">
                        <Link href={`/orders/${o.id}`} className="text-xs font-medium text-brand-blue hover:underline">
                          View order
                        </Link>
                        {open && run.status === "IN_PROGRESS" && can("delivery", "edit") && (
                          <button onClick={() => setRecordFor(o)} className="text-xs font-medium text-brand-primary hover:underline">
                            Record outcome
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>

            <dl className="grid grid-cols-2 gap-px border-y border-slate-100 bg-slate-100 text-sm">
              <div className="bg-white px-4 py-2.5">
                <dt className="text-xs text-apptext-secondary">Cash collected</dt>
                <dd className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(collected)}</dd>
              </div>
              <div className="bg-white px-4 py-2.5">
                <dt className="text-xs text-apptext-secondary">Goods returning</dt>
                <dd className={cn("font-semibold tabular-nums", custody.length ? "text-teal-700" : "text-apptext-primary")}>
                  {custody.reduce((s, r) => s + r.lines.reduce((n, l) => n + l.quantity, 0), 0)} pack(s)
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2 p-3">
              <button onClick={() => setDetailsFor(run)} className={btn.small}>
                <Eye className="size-3.5" aria-hidden /> Details
              </button>
              <button onClick={() => setLoadSheet(run)} className={btn.small}>
                <ClipboardList className="size-3.5" aria-hidden /> Load sheet
              </button>
              {rider && (
                <a href={`tel:${rider.phone}`} className={btn.small}>
                  <Phone className="size-3.5" aria-hidden /> Call rider
                </a>
              )}
              {run.status === "LOADING" && !run.loadVerified && can("delivery", "edit") && (
                <button onClick={() => verifyRunLoad(run.id)} className={btn.small}>
                  <ClipboardCheck className="size-3.5" aria-hidden /> Verify load
                </button>
              )}
              {run.status === "LOADING" && can("delivery", "edit") && (
                <button onClick={() => startRun(run.id)} className={cn(btn.small, "border-brand-primary bg-brand-primary text-white hover:bg-brand-hover")}>
                  <Play className="size-3.5" aria-hidden /> Start run
                </button>
              )}
              {run.status === "RETURNING" && rider && (
                <button onClick={() => setSettleFor(rider)} className={cn(btn.small, "ml-auto border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700")}>
                  <Banknote className="size-3.5" aria-hidden /> Settle rider
                </button>
              )}
            </div>
          </Card>
        );
      })}
      <Pagination {...runPager.props} className="rounded-xl border border-slate-200/80 bg-white lg:col-span-2" />

      {detailsFor && (
        <RunDetailsModal
          run={runs.find((r) => r.id === detailsFor.id) ?? detailsFor}
          onClose={() => setDetailsFor(null)}
          onRecordOutcome={(o) => {
            setDetailsFor(null);
            setRecordFor(o);
          }}
        />
      )}
      {loadSheet && <LoadSheetModal run={loadSheet} onClose={() => setLoadSheet(null)} />}
      {recordFor && (
        <Modal size="lg" title="Record delivery outcome" subtitle={`${recordFor.orderNumber} · ${recordFor.customerName} (on behalf of ${recordFor.assignedRider?.name})`} onClose={() => setRecordFor(null)}>
          <DeliveryOutcomeForm order={recordFor} onDone={() => setRecordFor(null)} onCancel={() => setRecordFor(null)} />
        </Modal>
      )}
      {settleFor && <SettlementModal rider={settleFor} onClose={() => setSettleFor(null)} />}
    </div>
  );
}

function RunDetailsModal({
  run,
  onClose,
  onRecordOutcome,
}: {
  run: DeliveryRun;
  onClose: () => void;
  onRecordOutcome: (o: Order) => void;
}) {
  const { orderById, riderById, returns, can } = useAppStore();
  const rider = riderById[run.riderId];
  const stops = run.orderIds.map((id) => orderById[id]).filter(Boolean);
  const done = stops.filter((o) => isClosedStatus(o.orderStatus)).length;
  const totalValue = stops.reduce((s, o) => s + o.grandTotal, 0);
  const expectedCash = stops.reduce((s, o) => s + amountToCollect(o), 0);
  const collected = stops.reduce((s, o) => s + (o.deliveryProof?.paymentMethod === "CASH" ? o.deliveryProof.amountCollected : 0), 0);
  const returningPacks = returns
    .filter((r) => r.runId === run.id && r.status === "IN_TRANSIT")
    .reduce((s, r) => s + r.lines.reduce((n, l) => n + l.quantity, 0), 0);

  return (
    <Modal
      size="xl"
      title={`Delivery run · ${run.runNumber}`}
      subtitle={rider ? `${rider.name} · ${VEHICLE_LABEL[rider.vehicleType]} (${rider.vehiclePlateNo})` : "Delivery run details"}
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          {rider ? (
            <a href={`tel:${rider.phone}`} className={btn.secondary}>
              <Phone className="size-4" aria-hidden /> Call {rider.name}
            </a>
          ) : (
            <span />
          )}
          <button onClick={onClose} className={btn.primary}>
            Close
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Run summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-surface/60 p-3.5">
          <div className="flex items-center gap-3">
            <RiderAvatar name={rider?.name ?? "?"} />
            <div>
              <p className="font-semibold text-apptext-primary">{rider?.name ?? "Unassigned"}</p>
              <p className="text-xs text-apptext-secondary">
                {rider ? `${rider.employeeCode} · ${rider.phone}` : run.runNumber}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={RUN_STATUS_META[run.status].badge}>{RUN_STATUS_META[run.status].label}</Badge>
            <Badge className={run.loadVerified ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}>
              {run.loadVerified ? "Load verified" : "Load not verified"}
            </Badge>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            ["Stops completed", `${done} / ${stops.length}`],
            ["Total order value", formatCurrency(totalValue)],
            ["Cash collected / due", `${formatCurrency(collected)} / ${formatCurrency(expectedCash)}`],
            ["Goods returning", `${returningPacks} pack(s)`],
          ].map(([label, val]) => (
            <div key={label} className="rounded-lg border border-slate-200/80 bg-white px-3 py-2.5">
              <dt className="text-xs text-apptext-secondary">{label}</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-apptext-primary">{val}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-apptext-secondary">
          <span>
            Date: <strong className="font-medium text-apptext-primary">{run.date}</strong>
          </span>
          <span>
            Started: <strong className="font-medium text-apptext-primary">{run.startedAt ? formatDateTime(run.startedAt) : "Not started yet"}</strong>
          </span>
          {run.settledAt && (
            <span>
              Settled: <strong className="font-medium text-apptext-primary">{formatDateTime(run.settledAt)}</strong>
            </span>
          )}
        </div>

        {/* Stop-by-stop details */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-apptext-primary">Stops ({stops.length})</h3>
          {stops.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-sm text-apptext-secondary">
              No orders attached to this run.
            </p>
          ) : (
            stops.map((o, i) => {
              const meta = ORDER_STATUS_META[o.orderStatus];
              const open = !isClosedStatus(o.orderStatus);
              return (
                <div key={o.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-surface/50 px-3.5 py-2.5">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold", open ? "bg-brand-light text-brand-primary" : "bg-emerald-100 text-emerald-700")}>
                        {open ? i + 1 : <CheckCircle2 className="size-4" aria-hidden />}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-apptext-primary">{o.customerName}</p>
                        <p className="text-xs text-apptext-secondary">
                          <span className="font-mono">{o.orderNumber}</span>
                          {o.deliveryChallanNumber && <span> · Challan: <span className="font-mono">{o.deliveryChallanNumber}</span></span>}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={meta.badge}>{meta.label}</Badge>
                      <Link href={`/orders/${o.id}`} onClick={onClose} className={btn.small}>
                        <ExternalLink className="size-3.5" aria-hidden /> Open order
                      </Link>
                      {open && run.status === "IN_PROGRESS" && can("delivery", "edit") && (
                        <button onClick={() => onRecordOutcome(o)} className={cn(btn.small, "border-brand-primary bg-brand-primary text-white hover:bg-brand-hover")}>
                          Record outcome
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-3 p-3.5 text-xs">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <p className="flex items-start gap-1.5 text-apptext-secondary">
                        <MapPin className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden />
                        <span>
                          {o.address || "No address provided"}
                          {o.landmark ? ` (${o.landmark})` : ""}
                        </span>
                      </p>
                      <p className="flex items-center gap-1.5 text-apptext-secondary">
                        <Phone className="size-3.5 shrink-0 text-slate-400" aria-hidden />
                        <a href={`tel:${o.phone}`} className="tabular-nums text-apptext-primary hover:underline">
                          {o.phone || "—"}
                        </a>
                      </p>
                    </div>

                    {/* Items */}
                    <div className="overflow-x-auto rounded-lg border border-slate-100">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-surface text-apptext-secondary">
                          <tr>
                            <th className="px-2.5 py-1.5 font-medium">Medicine</th>
                            <th className="px-2.5 py-1.5 font-medium">Unit</th>
                            <th className="px-2.5 py-1.5 text-right font-medium">Qty</th>
                            <th className="px-2.5 py-1.5 text-right font-medium">Price</th>
                            <th className="px-2.5 py-1.5 text-right font-medium">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {o.items.map((l) => (
                            <tr key={l.id}>
                              <td className="px-2.5 py-1.5 font-medium text-apptext-primary">{l.productName}</td>
                              <td className="px-2.5 py-1.5 text-apptext-secondary">{l.packSizeName}</td>
                              <td className="px-2.5 py-1.5 text-right tabular-nums">
                                {l.quantity}
                                {l.returnedQuantity ? <span className="ml-1 text-teal-700">(-{l.returnedQuantity})</span> : null}
                              </td>
                              <td className="px-2.5 py-1.5 text-right tabular-nums">{formatCurrency(l.unitPrice)}</td>
                              <td className="px-2.5 py-1.5 text-right font-medium tabular-nums">{formatCurrency(l.lineTotal)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Payment & delivery summary */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface/60 px-3 py-2">
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-apptext-secondary">
                        <span>Payment: <strong className="text-apptext-primary">{o.paymentMethod}</strong></span>
                        <span>Subtotal: <strong className="tabular-nums text-apptext-primary">{formatCurrency(o.subtotal)}</strong></span>
                        {o.discount > 0 && <span>Discount: <strong className="tabular-nums text-emerald-700">−{formatCurrency(o.discount)}</strong></span>}
                        {o.deliveryCharge > 0 && <span>Delivery: <strong className="tabular-nums text-apptext-primary">{formatCurrency(o.deliveryCharge)}</strong></span>}
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                        <span>Total: <strong className="text-brand-primary">{formatCurrency(o.grandTotal)}</strong></span>
                        <span>Paid: <strong className="text-emerald-700">{formatCurrency(o.paidAmount)}</strong></span>
                        {o.dueAmount > 0 && <span>Due: <strong className="text-rose-600">{formatCurrency(o.dueAmount)}</strong></span>}
                      </div>
                    </div>

                    {o.notes && (
                      <p className="text-apptext-secondary">
                        <strong className="font-medium text-apptext-primary">Note:</strong> {o.notes}
                      </p>
                    )}
                    {o.deliveryProof && (
                      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-emerald-800">
                        Proof ({o.deliveryProof.method}): collected <strong>{formatCurrency(o.deliveryProof.amountCollected)}</strong> via {o.deliveryProof.paymentMethod}
                        {o.deliveryProof.receivedBy ? ` · received by ${o.deliveryProof.receivedBy}` : ""}
                      </p>
                    )}
                    {o.failureReason && (
                      <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-rose-700">
                        Failure reason: {o.failureReason}
                      </p>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Delivery History                                                    */
/* ------------------------------------------------------------------ */

type HistoryStatusFilter = "ALL" | "DELIVERED" | "PARTIALLY_DELIVERED" | "FAILED_DELIVERY" | "RETURNED" | "CANCELLED";

function HistoryTab({ orders }: { orders: Order[] }) {
  const { returns, runs, riders, riderById } = useAppStore();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>("ALL");
  const [riderFilter, setRiderFilter] = useState("ALL");
  const [onlyWithReturn, setOnlyWithReturn] = useState(false);
  const [detailsOrder, setDetailsOrder] = useState<Order | null>(null);

  const runById = useMemo(() => Object.fromEntries(runs.map((r) => [r.id, r])), [runs]);
  const returnsByOrder = useMemo(() => {
    const map = new Map<string, ReturnRecord[]>();
    for (const r of returns) {
      const list = map.get(r.orderId) ?? [];
      list.push(r);
      map.set(r.orderId, list);
    }
    return map;
  }, [returns]);

  const counts = useMemo(() => {
    const c: Record<HistoryStatusFilter, number> = {
      ALL: orders.length,
      DELIVERED: 0,
      PARTIALLY_DELIVERED: 0,
      FAILED_DELIVERY: 0,
      RETURNED: 0,
      CANCELLED: 0,
    };
    for (const o of orders) {
      if (o.orderStatus in c) c[o.orderStatus as keyof typeof c]++;
    }
    return c;
  }, [orders]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== "ALL" && o.orderStatus !== statusFilter) return false;
      if (riderFilter !== "ALL" && o.assignedRider?.id !== riderFilter) return false;
      const orderReturns = returnsByOrder.get(o.id) ?? [];
      if (onlyWithReturn && orderReturns.length === 0) return false;
      if (!q) return true;
      const runNo = o.runId ? runById[o.runId]?.runNumber ?? "" : "";
      const retNos = orderReturns.map((r) => r.returnNumber).join(" ");
      return [
        o.orderNumber,
        o.deliveryChallanNumber ?? "",
        o.customerName,
        o.phone,
        o.assignedRider?.name ?? "",
        runNo,
        retNos,
      ].some((f) => f.toLowerCase().includes(q));
    });
  }, [orders, query, statusFilter, riderFilter, onlyWithReturn, returnsByOrder, runById]);

  const summary = useMemo(() => {
    let collected = 0;
    let returnedValue = 0;
    let withReturnCount = 0;
    for (const o of rows) {
      collected += o.deliveryProof?.amountCollected ?? o.paidAmount ?? 0;
      const rets = returnsByOrder.get(o.id) ?? [];
      if (rets.length > 0) withReturnCount++;
      returnedValue += rets.reduce((s, r) => s + r.totalValue, 0);
    }
    return { collected, returnedValue, withReturnCount };
  }, [rows, returnsByOrder]);

  const pager = usePagination(rows, {
    itemLabel: "deliveries",
    resetKey: [query, statusFilter, riderFilter, onlyWithReturn],
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs text-apptext-secondary">Completed deliveries</p>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-apptext-primary">{rows.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs text-apptext-secondary">Total collected</p>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-emerald-700">{formatCurrency(summary.collected)}</p>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs text-apptext-secondary">Orders with returns</p>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-amber-700">{summary.withReturnCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs text-apptext-secondary">Returned value</p>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-teal-700">{formatCurrency(summary.returnedValue)}</p>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="space-y-3 border-b border-slate-200 p-3 sm:p-4">
          <FilterPills
            label="Delivery outcome"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { id: "ALL", label: "All", count: counts.ALL },
              { id: "DELIVERED", label: "Delivered", count: counts.DELIVERED },
              { id: "PARTIALLY_DELIVERED", label: "Partial", count: counts.PARTIALLY_DELIVERED },
              { id: "FAILED_DELIVERY", label: "Failed", count: counts.FAILED_DELIVERY },
              { id: "RETURNED", label: "Returned", count: counts.RETURNED },
              { id: "CANCELLED", label: "Cancelled", count: counts.CANCELLED },
            ]}
          />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search order no., customer, rider, run no. or return no."
              className="flex-1"
            />
            <FormSelect
              aria-label="Rider"
              value={riderFilter}
              onChange={(e) => setRiderFilter(e.target.value)}
              className={cn(inputClass, "sm:w-48")}
            >
              <option value="ALL">All riders</option>
              {riders.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </FormSelect>
            <button
              type="button"
              onClick={() => setOnlyWithReturn((v) => !v)}
              className={cn(
                btn.small,
                "h-10 shrink-0",
                onlyWithReturn && "border-teal-300 bg-teal-50 text-teal-800"
              )}
            >
              <RotateCcw className="size-3.5" aria-hidden />
              Has return
            </button>
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={History}
            title="No delivery history yet"
            description={orders.length === 0 ? "Completed, partial, failed, or returned deliveries will appear here." : "Try another filter or search term."}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                <tr>
                  <th className="px-4 py-2.5">Order / Run</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Rider</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Outcome</th>
                  <th className="px-3 py-2.5">Return</th>
                  <th className="px-3 py-2.5 text-right">Total · Paid</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pager.items.map((o) => {
                  const meta = ORDER_STATUS_META[o.orderStatus];
                  const run = o.runId ? runById[o.runId] : undefined;
                  const rider = o.assignedRider ?? (run ? riderById[run.riderId] : undefined);
                  const orderReturns = returnsByOrder.get(o.id) ?? [];
                  const retPacks = orderReturns.reduce((s, r) => s + r.lines.reduce((n, l) => n + l.quantity, 0), 0);
                  const retVal = orderReturns.reduce((s, r) => s + r.totalValue, 0);
                  const closedAt = o.deliveredAt ?? o.timeline?.at(-1)?.at ?? o.createdAt;
                  return (
                    <tr key={o.id} className="align-middle transition hover:bg-surface/60">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setDetailsOrder(o)}
                          className="font-mono text-sm font-semibold text-brand-primary hover:underline"
                        >
                          {o.orderNumber}
                        </button>
                        <p className="font-mono text-[11px] text-apptext-secondary">
                          {run ? run.runNumber : o.deliveryChallanNumber || "—"}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-apptext-primary">{o.customerName}</p>
                        <p className="text-xs tabular-nums text-apptext-secondary">{o.phone || "—"}</p>
                      </td>
                      <td className="px-3 py-3 text-apptext-primary">
                        {rider ? (
                          <>
                            <p className="font-medium">{rider.name}</p>
                            <p className="text-xs text-apptext-secondary">{VEHICLE_LABEL[rider.vehicleType]}</p>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs text-apptext-secondary whitespace-nowrap">
                        {formatDateTime(closedAt)}
                      </td>
                      <td className="px-3 py-3">
                        <Badge className={meta.badge}>{meta.label}</Badge>
                      </td>
                      <td className="px-3 py-3">
                        {orderReturns.length > 0 ? (
                          <div className="space-y-0.5">
                            <Badge className="border-teal-200 bg-teal-50 text-teal-700">
                              <RotateCcw className="size-3" aria-hidden /> {orderReturns.length} return{orderReturns.length > 1 ? "s" : ""} ({retPacks} pack)
                            </Badge>
                            <p className="text-xs tabular-nums text-teal-800">{formatCurrency(retVal)}</p>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">No return</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        <p className="font-semibold text-apptext-primary">{formatCurrency(o.grandTotal)}</p>
                        <p className="text-xs text-apptext-secondary">
                          Paid <span className="font-medium text-emerald-700">{formatCurrency(o.deliveryProof?.amountCollected ?? o.paidAmount)}</span>
                          {o.dueAmount > 0 && (
                            <span className="ml-1 text-rose-600">· Due {formatCurrency(o.dueAmount)}</span>
                          )}
                        </p>
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <button onClick={() => setDetailsOrder(o)} className={btn.small}>
                          <Eye className="size-3.5" aria-hidden /> Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination {...pager.props} />
      </Card>

      {detailsOrder && (
        <DeliveryHistoryDetailsModal
          order={detailsOrder}
          run={detailsOrder.runId ? runById[detailsOrder.runId] : undefined}
          orderReturns={returnsByOrder.get(detailsOrder.id) ?? []}
          onClose={() => setDetailsOrder(null)}
        />
      )}
    </div>
  );
}

function DeliveryHistoryDetailsModal({
  order: o,
  run,
  orderReturns,
  onClose,
}: {
  order: Order;
  run?: DeliveryRun;
  orderReturns: ReturnRecord[];
  onClose: () => void;
}) {
  const { riderById } = useAppStore();
  const rider = o.assignedRider ?? (run ? riderById[run.riderId] : undefined);
  const meta = ORDER_STATUS_META[o.orderStatus];

  return (
    <Modal
      size="xl"
      title={`Delivery details · ${o.orderNumber}`}
      subtitle={`${o.customerName}${run ? ` · ${run.runNumber}` : ""}`}
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Link href={`/orders/${o.id}`} onClick={onClose} className={btn.secondary}>
            <ExternalLink className="size-4" aria-hidden /> Open full order
          </Link>
          <button onClick={onClose} className={btn.primary}>
            Close
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Status & Meta */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-surface/60 p-3.5">
          <div>
            <p className="font-semibold text-apptext-primary">{o.customerName}</p>
            <p className="text-xs text-apptext-secondary">
              <span className="font-mono">{o.orderNumber}</span>
              {o.deliveryChallanNumber && ` · Challan: ${o.deliveryChallanNumber}`}
              {run && ` · Run: ${run.runNumber}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={meta.badge}>{meta.label}</Badge>
            {o.deliveryType && <DeliveryTypeTag type={o.deliveryType} />}
          </div>
        </div>

        {/* Customer & Rider */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-1.5">
            <p className="font-semibold text-apptext-primary">Customer &amp; delivery address</p>
            <p className="flex items-start gap-1.5 text-apptext-secondary">
              <MapPin className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden />
              <span>
                {o.address || "No address"}
                {o.landmark ? ` (${o.landmark})` : ""}
              </span>
            </p>
            <p className="flex items-center gap-1.5 text-apptext-secondary">
              <Phone className="size-3.5 shrink-0 text-slate-400" aria-hidden />
              <a href={`tel:${o.phone}`} className="tabular-nums text-apptext-primary hover:underline">
                {o.phone || "—"}
              </a>
            </p>
            {o.notes && <p className="text-apptext-secondary">Note: <span className="text-apptext-primary">{o.notes}</span></p>}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-1.5">
            <p className="font-semibold text-apptext-primary">Rider &amp; timing</p>
            {rider ? (
              <p className="text-apptext-secondary">
                Rider: <strong className="text-apptext-primary">{rider.name}</strong> ({VEHICLE_LABEL[rider.vehicleType]} · {rider.vehiclePlateNo})
              </p>
            ) : (
              <p className="text-apptext-secondary">Rider: —</p>
            )}
            <p className="text-apptext-secondary">Ordered: <span className="text-apptext-primary">{formatDateTime(o.createdAt)}</span></p>
            {o.dispatchedAt && <p className="text-apptext-secondary">Dispatched: <span className="text-apptext-primary">{formatDateTime(o.dispatchedAt)}</span></p>}
            {o.deliveredAt && <p className="text-apptext-secondary">Delivered: <span className="text-apptext-primary">{formatDateTime(o.deliveredAt)}</span></p>}
          </div>
        </div>

        {/* Ordered Items */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 bg-surface/50 px-3.5 py-2 text-xs font-semibold text-apptext-primary">
            Order items ({o.items.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-apptext-secondary">
                <tr>
                  <th className="px-3 py-2 font-medium">Medicine</th>
                  <th className="px-3 py-2 font-medium">Unit</th>
                  <th className="px-3 py-2 text-right font-medium">Ordered</th>
                  <th className="px-3 py-2 text-right font-medium">Delivered</th>
                  <th className="px-3 py-2 text-right font-medium">Returned</th>
                  <th className="px-3 py-2 text-right font-medium">Price</th>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {o.items.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 font-medium text-apptext-primary">{l.productName}</td>
                    <td className="px-3 py-2 text-apptext-secondary">{l.packSizeName}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.quantity}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{l.deliveredQuantity ?? (o.orderStatus === "DELIVERED" ? l.quantity : "—")}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-teal-700">
                      {l.returnedQuantity ? `${l.returnedQuantity}${l.returnReason ? ` (${RETURN_REASON_META[l.returnReason]?.label ?? l.returnReason})` : ""}` : "0"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(l.unitPrice)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCurrency(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Payment & Delivery Proof */}
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-apptext-secondary">
              <span>Method: <strong className="text-apptext-primary">{o.paymentMethod}</strong></span>
              <span>Subtotal: <strong className="tabular-nums text-apptext-primary">{formatCurrency(o.subtotal)}</strong></span>
              {o.discount > 0 && <span>Discount: <strong className="tabular-nums text-emerald-700">−{formatCurrency(o.discount)}</strong></span>}
              {o.deliveryCharge > 0 && <span>Delivery: <strong className="tabular-nums text-apptext-primary">{formatCurrency(o.deliveryCharge)}</strong></span>}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
              {o.originalGrandTotal && (
                <span className="text-slate-400 line-through">{formatCurrency(o.originalGrandTotal)}</span>
              )}
              <span>Total: <strong className="text-brand-primary">{formatCurrency(o.grandTotal)}</strong></span>
              <span>Paid: <strong className="text-emerald-700">{formatCurrency(o.paidAmount)}</strong></span>
              {o.dueAmount > 0 && <span>Due: <strong className="text-rose-600">{formatCurrency(o.dueAmount)}</strong></span>}
            </div>
          </div>
          {o.deliveryProof && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">
              Proof (<strong>{o.deliveryProof.method}</strong>): collected <strong>{formatCurrency(o.deliveryProof.amountCollected)}</strong> via{" "}
              <strong>{o.deliveryProof.paymentMethod}</strong>
              {o.deliveryProof.receivedBy ? ` · received by ${o.deliveryProof.receivedBy}` : ""}
              {o.deliveryProof.capturedAt ? ` · ${formatDateTime(o.deliveryProof.capturedAt)}` : ""}
            </p>
          )}
          {o.failureReason && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
              Failure reason: {o.failureReason}
            </p>
          )}
          {o.cancelReason && (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
              Cancel reason: {o.cancelReason}
            </p>
          )}
        </div>

        {/* Return History */}
        <div className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-apptext-primary">
            <RotateCcw className="size-4 text-teal-700" aria-hidden />
            Return history ({orderReturns.length})
          </h3>
          {orderReturns.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-xs text-apptext-secondary">
              No returns recorded for this order.
            </p>
          ) : (
            orderReturns.map((r) => (
              <div key={r.id} className="overflow-hidden rounded-xl border border-teal-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-100 bg-teal-50/60 px-3.5 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/returns/${r.id}`} onClick={onClose} className="font-mono font-semibold text-teal-900 hover:underline">
                      {r.returnNumber}
                    </Link>
                    <Badge className={RETURN_SOURCE_META[r.source]?.badge ?? ""}>{RETURN_SOURCE_META[r.source]?.label ?? r.source}</Badge>
                    <Badge className={RETURN_STATUS_META[r.status]?.badge ?? ""}>{RETURN_STATUS_META[r.status]?.label ?? r.status}</Badge>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums text-teal-900">{formatCurrency(r.totalValue)}</span>
                    <Link href={`/returns/${r.id}`} onClick={onClose} className="font-medium text-brand-primary hover:underline">
                      View return →
                    </Link>
                  </div>
                </div>
                <div className="space-y-2 p-3 text-xs">
                  <ul className="divide-y divide-slate-100">
                    {r.lines.map((l, idx) => (
                      <li key={l.orderItemId ?? idx} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <div>
                          <span className="font-medium text-apptext-primary">{l.productName}</span>
                          <span className="ml-1.5 text-apptext-secondary">· {RETURN_REASON_META[l.reason]?.label ?? l.reason}</span>
                        </div>
                        <div className="flex flex-wrap gap-2 tabular-nums text-apptext-secondary">
                          <span>Returned: <strong className="text-apptext-primary">{l.quantity}</strong></span>
                          {l.receivedQuantity !== undefined && <span>Received: <strong className="text-apptext-primary">{l.receivedQuantity}</strong></span>}
                          {l.sellableQuantity !== undefined && <span className="text-emerald-700">Sellable: <strong>{l.sellableQuantity}</strong></span>}
                          {l.damagedQuantity !== undefined && <span className="text-rose-600">Damaged: <strong>{l.damagedQuantity}</strong></span>}
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-apptext-secondary">
                    <span>Created: {formatDateTime(r.createdAt)}</span>
                    {r.receivedAt && <span>Received: {formatDateTime(r.receivedAt)}</span>}
                    {r.inspectedAt && <span>Inspected: {formatDateTime(r.inspectedAt)}</span>}
                    {r.shortageQuantity ? <span className="font-medium text-rose-600">Shortage: {r.shortageQuantity} pack(s)</span> : null}
                  </div>
                  {r.note && <p className="text-apptext-secondary">Note: {r.note}</p>}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Order Timeline */}
        {o.timeline && o.timeline.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-apptext-primary">Timeline</h3>
            <ol className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
              {o.timeline.map((ev, idx) => (
                <li key={`${ev.at}-${idx}`} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    <strong className="font-medium text-apptext-primary">{ev.label}</strong>
                    {ev.note && <span className="ml-1.5 text-apptext-secondary">— {ev.note}</span>}
                    {ev.by && <span className="ml-1.5 text-slate-400">by {ev.by}</span>}
                  </span>
                  <span className="tabular-nums text-slate-400">{formatDateTime(ev.at)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Zones                                                               */
/* ------------------------------------------------------------------ */

function ZonesTab() {
  const rulesQ = useDeliveryRulesQuery();
  const zoneRules = rulesQ.data ?? [];
  return (
    <section className="space-y-4">
      <div className="flex gap-3 rounded-xl border border-brand-blue/20 bg-brand-light/40 p-4 text-sm text-apptext-primary">
        <Info className="mt-0.5 size-5 shrink-0 text-brand-blue" aria-hidden />
        <p className="text-pretty">
          Delivery charges come from the customer&apos;s zone, the order total (free above the threshold) and the delivery type. Proof of
          delivery and partial-delivery rules are in{" "}
          <Link href="/settings/delivery" className="font-medium text-brand-primary underline">
            Settings → Delivery
          </Link>
          .
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rulesQ.isLoading && <p className="text-sm text-apptext-secondary">Loading delivery zones…</p>}
        {!rulesQ.isLoading && zoneRules.length === 0 && (
          <p className="text-sm text-apptext-secondary">No delivery zones yet. New orders use the default charge until zones are added.</p>
        )}
        {zoneRules.map((rule) => (
          <Card key={rule.id} className="flex flex-col">
            <div className="flex items-start justify-between gap-3 p-5 pb-3">
              <div>
                <h3 className="text-balance font-semibold text-apptext-primary">{rule.zoneName}</h3>
                <p className="text-sm text-apptext-secondary">
                  {rule.district}, {rule.division}
                </p>
              </div>
              <Badge className={rule.isActive ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-500"}>
                {rule.isActive ? "Active" : "Inactive"}
              </Badge>
            </div>
            <dl className="mx-5 divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
              {[
                ["Standard charge", formatCurrency(rule.standardDeliveryFee)],
                ["Express charge", formatCurrency(rule.expressDeliveryFee)],
                ["Free delivery above", formatCurrency(rule.minOrderForFreeDelivery)],
                ["Weight surcharge", `${formatCurrency(rule.weightSurchargePerKg)} / kg`],
                ["Delivery time", rule.estimatedTransitHours],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-3 py-2">
                  <dt className="text-apptext-secondary">{label}</dt>
                  <dd className="font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="p-5 pt-4">
              <p className="mb-2 text-xs font-medium text-apptext-secondary">Areas covered ({(rule.areasCovered ?? []).length})</p>
              <div className="flex flex-wrap gap-1.5">
                {(rule.areasCovered ?? []).map((a) => (
                  <span key={a} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                    {a}
                  </span>
                ))}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
