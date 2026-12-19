"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Banknote, CheckCircle2, Info, Phone, Smartphone, Truck, Undo2, Users } from "lucide-react";
import { DeliveryPersonnel } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { formatDateTime } from "@/lib/inventory";
import { RETURN_REASON_META, RETURN_SOURCE_META } from "@/lib/orders";
import { useAppStore } from "@/lib/store/AppStore";
import { Badge, btn, Card, CardHeader, EmptyState, PageHeader, StatCard, Tabs } from "@/components/ui";
import { RIDER_STATUS, RiderAvatar, RUN_STATUS_META, VEHICLE_LABEL } from "@/components/delivery/shared";
import { SettlementModal } from "@/components/delivery/SettlementModal";
import { Pagination, usePagination } from "@/components/ui/pagination";

/**
 * Rider management: everything about the riders themselves, moved out of the
 * Delivery board. Same data and the same actions as before (roster, end-of-day
 * cash and goods settlement, returned goods still with riders).
 */
type Tab = "riders" | "settlement" | "custody";

const TABS: Tab[] = ["riders", "settlement", "custody"];

export default function RidersPage() {
  return (
    <Suspense>
      <RidersFromUrl />
    </Suspense>
  );
}

/** Remount when ?tab= changes (e.g. from a notification link). */
function RidersFromUrl() {
  const raw = useSearchParams().get("tab") as Tab | null;
  const tab = raw && TABS.includes(raw) ? raw : "riders";
  return <RiderManagement key={tab} initialTab={tab} />;
}

function RiderManagement({ initialTab }: { initialTab: Tab }) {
  const { riders, returns, settlements } = useAppStore();
  const [tab, setTab] = useState<Tab>(initialTab);

  const custody = returns.filter((r) => r.status === "IN_TRANSIT");
  const custodyPacks = custody.reduce((s, r) => s + r.lines.reduce((n, l) => n + l.quantity, 0), 0);
  const cashWithRiders = riders.reduce((s, r) => s + r.cashInHand, 0);
  const toSettle = riders.filter((r) => r.cashInHand > 0 || custody.some((c) => c.riderId === r.id));
  const shortages = settlements.filter((s) => s.status === "SHORTAGE").length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Rider management"
        description="Your riders, the cash and returned goods they are carrying, and end-of-day settlement."
        actions={
          <Link href="/rider" className={btn.secondary}>
            <Smartphone className="size-4" aria-hidden /> Open rider app
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Riders on road" value={riders.filter((r) => r.status === "ON_DELIVERY").length} hint={`of ${riders.length} riders`} icon={Truck} tone="slate" onClick={() => setTab("riders")} active={tab === "riders"} />
        <StatCard label="Cash with riders" value={formatCurrency(cashWithRiders)} hint={`${toSettle.length} rider(s) to settle`} icon={Banknote} tone="green" onClick={() => setTab("settlement")} active={tab === "settlement"} />
        <StatCard label="Packs with riders" value={custodyPacks} hint={`${custody.length} return(s) in transit`} icon={Undo2} tone="amber" onClick={() => setTab("custody")} active={tab === "custody"} />
        <StatCard label="Settlement shortages" value={shortages} hint="All time" icon={AlertTriangle} tone="rose" onClick={() => setTab("settlement")} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        label="Rider sections"
        tabs={[
          { id: "riders", label: "Riders", count: riders.length, icon: Users },
          { id: "settlement", label: "Cash & settlement", count: toSettle.length, icon: Banknote },
          { id: "custody", label: "Goods with riders", count: custody.length, icon: Undo2 },
        ]}
      />

      {tab === "riders" && <RidersTab />}
      {tab === "settlement" && <SettlementTab toSettle={toSettle} />}
      {tab === "custody" && <CustodyTab />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Returns in custody                                                  */
/* ------------------------------------------------------------------ */

function CustodyTab() {
  const { returns, riderById } = useAppStore();
  const custody = returns.filter((r) => r.status === "IN_TRANSIT");
  const pager = usePagination(custody, { itemLabel: "returns" });

  return (
    <Card>
      <CardHeader
        title="Returned goods still with riders"
        description="Goods the customer didn't accept. They are checked in at the rider's settlement and then inspected in Returns."
        actions={
          <Link href="/returns" className={btn.secondary}>
            Open returns
          </Link>
        }
      />
      {custody.length === 0 ? (
        <EmptyState icon={Undo2} title="No goods in transit" description="Partial and failed deliveries show up here until the rider hands them over." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-100 bg-surface text-xs text-apptext-secondary">
              <tr>
                <th className="px-5 py-2.5 font-medium">Return</th>
                <th className="px-3 py-2.5 font-medium">Rider</th>
                <th className="px-3 py-2.5 font-medium">Items</th>
                <th className="px-3 py-2.5 font-medium">Reason</th>
                <th className="px-3 py-2.5 text-right font-medium">Value</th>
                <th className="px-5 py-2.5 font-medium">Since</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pager.items.map((r) => (
                <tr key={r.id} className="hover:bg-surface/60">
                  <td className="px-5 py-3">
                    <Link href={`/returns/${r.id}`} className="font-mono text-sm font-medium text-brand-primary hover:underline">
                      {r.returnNumber}
                    </Link>
                    <p className="text-xs text-apptext-secondary">{r.customerName}</p>
                    <Badge className={cn("mt-1", RETURN_SOURCE_META[r.source].badge)}>{RETURN_SOURCE_META[r.source].label}</Badge>
                  </td>
                  <td className="px-3 py-3 text-apptext-primary">{r.riderId ? riderById[r.riderId]?.name : "—"}</td>
                  <td className="px-3 py-3">
                    {r.lines.map((l) => (
                      <p key={l.orderItemId} className="text-apptext-primary">
                        <span className="font-semibold tabular-nums">{l.quantity}</span> × {l.productName}
                      </p>
                    ))}
                  </td>
                  <td className="px-3 py-3 text-xs text-apptext-secondary">{[...new Set(r.lines.map((l) => RETURN_REASON_META[l.reason].label))].join(", ")}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatCurrency(r.totalValue)}</td>
                  <td className="px-5 py-3 text-xs text-apptext-secondary">{formatDateTime(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination {...pager.props} />
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Settlement                                                          */
/* ------------------------------------------------------------------ */

function SettlementTab({ toSettle }: { toSettle: DeliveryPersonnel[] }) {
  const { returns, settlements, riderById, runs } = useAppStore();
  const [settleFor, setSettleFor] = useState<DeliveryPersonnel | null>(null);
  const historyPager = usePagination(settlements, { itemLabel: "settlements" });

  return (
    <div className="space-y-5">
      <div className="flex gap-3 rounded-xl border border-brand-blue/20 bg-brand-light/40 p-4 text-sm text-apptext-primary">
        <Info className="mt-0.5 size-5 shrink-0 text-brand-blue" aria-hidden />
        <p className="text-pretty">
          At the end of the run the rider hands over <strong>cash</strong> and any <strong>returned goods</strong>. Both are counted
          against what was recorded at the door. Any mismatch is saved as a shortage against the rider.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {toSettle.length === 0 && (
          <Card className="md:col-span-2 xl:col-span-3">
            <EmptyState icon={CheckCircle2} title="Everyone is settled" description="No rider is holding cash or returned goods." />
          </Card>
        )}
        {toSettle.map((r) => {
          const custody = returns.filter((x) => x.riderId === r.id && x.status === "IN_TRANSIT");
          const packs = custody.reduce((s, x) => s + x.lines.reduce((n, l) => n + l.quantity, 0), 0);
          const run = runs.find((x) => x.riderId === r.id && x.status !== "SETTLED");
          return (
            <Card key={r.id} className="p-4">
              <div className="flex items-center gap-3">
                <RiderAvatar name={r.name} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-apptext-primary">{r.name}</p>
                  <p className="text-xs text-apptext-secondary">{run ? `${run.runNumber} · ${RUN_STATUS_META[run.status].label}` : "No open run"}</p>
                </div>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-amber-50 p-3">
                  <dt className="text-xs text-amber-800">Cash in hand</dt>
                  <dd className="text-lg font-bold tabular-nums text-amber-900">{formatCurrency(r.cashInHand)}</dd>
                </div>
                <div className="rounded-lg bg-teal-50 p-3">
                  <dt className="text-xs text-teal-800">Goods to return</dt>
                  <dd className="text-lg font-bold tabular-nums text-teal-900">{packs} pack(s)</dd>
                </div>
              </dl>
              {run && run.status === "IN_PROGRESS" && <p className="mt-3 text-xs text-amber-700">Run still on the road. You can settle what has been collected so far.</p>}
              <button onClick={() => setSettleFor(r)} className={cn(btn.primary, "mt-4 w-full")}>
                <Banknote className="size-4" aria-hidden /> Settle now
              </button>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader title="Settlement history" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-100 bg-surface text-xs text-apptext-secondary">
              <tr>
                <th className="px-5 py-2.5 font-medium">Settlement</th>
                <th className="px-3 py-2.5 font-medium">Rider</th>
                <th className="px-3 py-2.5 text-right font-medium">Cash expected</th>
                <th className="px-3 py-2.5 text-right font-medium">Cash received</th>
                <th className="px-3 py-2.5 text-right font-medium">Goods</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-5 py-2.5 font-medium">By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {historyPager.items.map((s) => (
                <tr key={s.id}>
                  <td className="px-5 py-3">
                    <p className="font-mono text-sm text-apptext-primary">{s.settlementNumber}</p>
                    <p className="text-xs text-apptext-secondary">{formatDateTime(s.settledAt)}</p>
                  </td>
                  <td className="px-3 py-3">{riderById[s.riderId]?.name}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatCurrency(s.cashExpected)}</td>
                  <td className={cn("px-3 py-3 text-right font-semibold tabular-nums", s.cashReceived < s.cashExpected && "text-rose-600")}>{formatCurrency(s.cashReceived)}</td>
                  <td className={cn("px-3 py-3 text-right tabular-nums", s.goodsReceived < s.goodsExpected && "text-rose-600")}>
                    {s.goodsReceived} / {s.goodsExpected}
                  </td>
                  <td className="px-3 py-3">
                    <Badge className={s.status === "BALANCED" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"}>
                      {s.status === "BALANCED" ? "Balanced" : "Shortage"}
                    </Badge>
                    {s.note && <p className="mt-1 max-w-xs text-xs text-apptext-secondary">{s.note}</p>}
                  </td>
                  <td className="px-5 py-3 text-xs text-apptext-secondary">{s.settledBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination {...historyPager.props} />
      </Card>

      {settleFor && <SettlementModal rider={settleFor} onClose={() => setSettleFor(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Riders                                                              */
/* ------------------------------------------------------------------ */

function RidersTab() {
  const { riders, orders, returns, settlements } = useAppStore();
  const stats = useMemo(
    () =>
      Object.fromEntries(
        riders.map((r) => {
          const mine = orders.filter((o) => o.assignedRider?.id === r.id);
          const delivered = mine.filter((o) => o.orderStatus === "DELIVERED").length;
          const partial = mine.filter((o) => o.orderStatus === "PARTIALLY_DELIVERED").length;
          const failed = mine.filter((o) => o.orderStatus === "FAILED_DELIVERY").length;
          const total = delivered + partial + failed;
          const shortages = settlements.filter((s) => s.riderId === r.id && s.status === "SHORTAGE").length;
          return [r.id, { delivered, partial, failed, success: total ? Math.round(((delivered + partial) / total) * 100) : 100, shortages, returns: returns.filter((x) => x.riderId === r.id).length }];
        })
      ),
    [riders, orders, returns, settlements]
  );

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      {riders.map((r) => {
        const st = RIDER_STATUS[r.status];
        const s = stats[r.id];
        return (
          <Card key={r.id} className="flex flex-col">
            <div className="flex items-start justify-between gap-3 p-4">
              <div className="flex items-center gap-3">
                <RiderAvatar name={r.name} />
                <div>
                  <p className="font-semibold text-apptext-primary">{r.name}</p>
                  <p className="font-mono text-xs text-slate-400">{r.employeeCode}</p>
                </div>
              </div>
              <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", st.text)}>
                <span className={cn("size-2 rounded-full", st.dot)} /> {st.label}
              </span>
            </div>
            <p className="px-4 text-xs text-apptext-secondary">
              {VEHICLE_LABEL[r.vehicleType]} · <span className="font-mono">{r.vehiclePlateNo}</span>
            </p>
            <dl className="mt-3 grid grid-cols-3 gap-px border-y border-slate-100 bg-slate-100 text-center">
              {[
                ["Delivered", s.delivered, "text-emerald-700"],
                ["Partial", s.partial, "text-teal-700"],
                ["Failed", s.failed, "text-rose-600"],
              ].map(([l, v, c]) => (
                <div key={l as string} className="bg-white py-2.5">
                  <dt className="text-[11px] text-apptext-secondary">{l}</dt>
                  <dd className={cn("text-lg font-bold tabular-nums", c as string)}>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex-1 space-y-1 p-4 text-sm">
              <p className="flex justify-between">
                <span className="text-apptext-secondary">Success rate</span>
                <span className="font-semibold tabular-nums">{s.success}%</span>
              </p>
              <p className="flex justify-between">
                <span className="text-apptext-secondary">Cash in hand</span>
                <span className={cn("font-semibold tabular-nums", r.cashInHand > 0 && "text-amber-700")}>{formatCurrency(r.cashInHand)}</span>
              </p>
              <p className="flex justify-between">
                <span className="text-apptext-secondary">Settlement shortages</span>
                <span className={cn("font-semibold tabular-nums", s.shortages > 0 && "text-rose-600")}>{s.shortages}</span>
              </p>
            </div>
            <div className="border-t border-slate-100 p-3">
              <a href={`tel:${r.phone}`} className={cn(btn.secondary, "w-full")}>
                <Phone className="size-4 text-brand-blue" aria-hidden /> {r.phone}
              </a>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
