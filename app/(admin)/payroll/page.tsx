"use client";

import React, { useMemo, useState } from "react";
import { Banknote, Bike, BriefcaseBusiness, CheckCircle2, ChevronLeft, ChevronRight, Clock, Gift, Pencil, Plus, Trash2, Undo2, UserPlus, Users, Wallet } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { formatDay } from "@/lib/inventory";
import { useAppStore } from "@/lib/store/AppStore";
import { Badge, btn, Card, EmptyState, Field, FilterPills, inputClass, Modal, PageHeader, SearchInput, StatCard, Switch } from "@/components/ui";
import { FormSelect } from "@/components/ui/select";
import { Pagination, usePagination } from "@/components/ui/pagination";
import {
  PAID_FROM,
  PAY_ITEM_KINDS,
  PAYROLL_START_MONTH,
  PaidFrom,
  PayItemKind,
  Staff,
  StaffKind,
  monthLabel,
  payItemKind,
  shiftMonth,
  useFinance,
} from "@/components/finance/FinanceProvider";

type Filter = "ALL" | "OFFICE" | "RIDER" | "PARTIAL" | "UNPAID" | "INACTIVE";

export default function PayrollPage() {
  const { can } = useAppStore();
  const { staff, summaryFor } = useFinance();
  const [month, setMonth] = useState(PAYROLL_START_MONTH);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Staff | "new" | null>(null);
  const [extraFor, setExtraFor] = useState<Staff | null>(null);
  const [payFor, setPayFor] = useState<Staff | null>(null);
  const [detailsFor, setDetailsFor] = useState<Staff | null>(null);

  const canEdit = can("accounts", "create");
  const active = staff.filter((s) => s.active);
  const sums = useMemo(() => Object.fromEntries(staff.map((s) => [s.id, summaryFor(s.id, month)])), [staff, month, summaryFor]);
  const totalDue = active.reduce((t, s) => t + sums[s.id].net, 0);
  const paid = active.reduce((t, s) => t + sums[s.id].paidTotal, 0);
  const remaining = active.reduce((t, s) => t + sums[s.id].remaining, 0);
  const paidCount = active.filter((s) => sums[s.id].status === "PAID").length;
  const partialCount = active.filter((s) => sums[s.id].status === "PARTIAL").length;
  const waitingCount = active.filter((s) => sums[s.id].remaining > 0).length;

  const list = staff
    .filter((s) => {
      if (filter === "INACTIVE") return !s.active;
      if (!s.active) return false;
      if (filter === "OFFICE") return s.kind === "OFFICE";
      if (filter === "RIDER") return s.kind === "RIDER";
      if (filter === "PARTIAL") return sums[s.id].status === "PARTIAL";
      if (filter === "UNPAID") return sums[s.id].remaining > 0;
      return true;
    })
    .filter((s) => !query.trim() || `${s.name} ${s.role} ${s.phone}`.toLowerCase().includes(query.trim().toLowerCase()));
  const pager = usePagination(list, { itemLabel: "staff", pageSize: 20, resetKey: [filter, query, month] });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payroll"
        description="All staff in one place, riders included. Pay full or partial salaries and view complete payment history."
        actions={
          canEdit && (
            <button onClick={() => setEditing("new")} className={btn.primary}>
              <UserPlus className="size-4" aria-hidden /> Add staff
            </button>
          )
        }
      />

      {/* Month switcher */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3">
        <button onClick={() => setMonth((m) => shiftMonth(m, -1))} className={btn.small} aria-label="Previous month">
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        <div className="text-center">
          <p className="text-xs font-medium uppercase tracking-wide text-indigo-500">Salary month</p>
          <p className="text-lg font-bold text-indigo-900">{monthLabel(month)}</p>
        </div>
        <button onClick={() => setMonth((m) => shiftMonth(m, 1))} className={btn.small} aria-label="Next month">
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total salary this month" value={formatCurrency(totalDue)} hint="Salary + extras − cuts" icon={Wallet} tone="blue" />
        <StatCard
          label="Already paid"
          value={formatCurrency(paid)}
          hint={partialCount > 0 ? `${paidCount} full · ${partialCount} partial` : `${paidCount} of ${active.length} staff`}
          icon={CheckCircle2}
          tone="green"
        />
        <StatCard label="Still to pay" value={formatCurrency(remaining)} hint={`${waitingCount} staff waiting`} icon={Banknote} tone="amber" />
        <StatCard label="Staff" value={active.length} hint={`${active.filter((s) => s.kind === "RIDER").length} riders · ${active.filter((s) => s.kind === "OFFICE").length} office`} icon={Users} tone="violet" />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <FilterPills
          value={filter}
          onChange={setFilter}
          label="Show"
          options={[
            { id: "ALL", label: "All staff", count: active.length },
            { id: "OFFICE", label: "Office staff", count: active.filter((s) => s.kind === "OFFICE").length },
            { id: "RIDER", label: "Riders", count: active.filter((s) => s.kind === "RIDER").length },
            { id: "PARTIAL", label: "Partial", count: partialCount },
            { id: "UNPAID", label: "Remaining", count: waitingCount },
            { id: "INACTIVE", label: "Inactive", count: staff.length - active.length },
          ]}
        />
        <SearchInput value={query} onChange={setQuery} placeholder="Search name, job or phone" className="sm:w-64" />
      </div>

      {list.length === 0 ? (
        <Card>
          <EmptyState icon={Users} title="No staff here" description="Try another filter, or add a new staff member." />
        </Card>
      ) : (
        <Card className="overflow-hidden bg-slate-50/60">
          <div className="grid grid-cols-1 gap-3 p-3 sm:p-4 md:grid-cols-2 2xl:grid-cols-3">
            {pager.items.map((s) => {
              const sum = sums[s.id];
              const isRider = s.kind === "RIDER";
              const pct = sum.net > 0 ? Math.min(100, Math.round((sum.paidTotal / sum.net) * 100)) : 0;
              return (
                <div
                  key={s.id}
                  className={cn(
                    "flex flex-col rounded-xl border p-4 shadow-sm",
                    !s.active ? "border-slate-200 bg-slate-100/80" : isRider ? "border-emerald-100 bg-emerald-50/70" : "border-sky-100 bg-sky-50/70"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", isRider ? "bg-emerald-100 text-emerald-700" : "bg-sky-100 text-sky-700")}>
                        {isRider ? <Bike className="size-5" aria-hidden /> : <BriefcaseBusiness className="size-5" aria-hidden />}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-apptext-primary">{s.name}</p>
                        <p className="truncate text-xs text-apptext-secondary">
                          {s.role}
                          {s.phone && ` · ${s.phone}`}
                        </p>
                      </div>
                    </div>
                    {sum.status === "PAID" ? (
                      <Badge className="border-emerald-200 bg-white text-emerald-700">
                        <CheckCircle2 className="size-3" aria-hidden /> Paid
                      </Badge>
                    ) : sum.status === "PARTIAL" ? (
                      <Badge className="border-sky-200 bg-white text-sky-700">
                        <Clock className="size-3" aria-hidden /> Partial
                      </Badge>
                    ) : !s.active ? (
                      <Badge className="border-slate-200 bg-white text-slate-500">Inactive</Badge>
                    ) : s.salary === 0 ? (
                      <Badge className="border-amber-200 bg-white text-amber-700">Salary not set</Badge>
                    ) : (
                      <Badge className="border-amber-200 bg-white text-amber-700">Not paid</Badge>
                    )}
                  </div>

                  <dl className="mt-4 space-y-1.5 rounded-lg bg-white/80 p-3 text-sm">
                    <Row label="Monthly salary" value={s.salary ? formatCurrency(sum.salary) : "—"} />
                    <Row label="Bonus & extras" value={sum.additions ? `+ ${formatCurrency(sum.additions)}` : "—"} tone={sum.additions ? "text-emerald-700" : undefined} />
                    <Row label="Cuts & advance" value={sum.deductions ? `− ${formatCurrency(sum.deductions)}` : "—"} tone={sum.deductions ? "text-rose-600" : undefined} />
                    <div className="flex items-center justify-between border-t border-slate-100 pt-1.5">
                      <dt className="font-semibold text-apptext-primary">Net pay</dt>
                      <dd className="text-base font-bold tabular-nums text-apptext-primary">{formatCurrency(sum.net)}</dd>
                    </div>
                    {(sum.paidTotal > 0 || sum.status === "PARTIAL") && (
                      <>
                        <Row label={`Paid (${sum.payments.length})`} value={formatCurrency(sum.paidTotal)} tone="font-semibold text-emerald-700" />
                        <Row label="Remaining due" value={formatCurrency(sum.remaining)} tone={sum.remaining > 0 ? "font-semibold text-amber-700" : "text-slate-500"} />
                        <div className="pt-1">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                            <div
                              className={cn("h-full rounded-full transition-all", sum.status === "PAID" ? "bg-emerald-500" : "bg-sky-500")}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </dl>

                  {sum.payment && (
                    <p className="mt-2 text-xs text-slate-600">
                      Last paid {formatDay(sum.payment.paidOn)} · {formatCurrency(sum.payment.amount)} ({sum.payment.paidFrom})
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {canEdit && s.active && sum.remaining > 0 && s.salary > 0 && (
                      <button onClick={() => setPayFor(s)} className={cn(btn.success, "flex-1")}>
                        <Banknote className="size-4" aria-hidden /> {sum.status === "PARTIAL" ? "Pay remaining" : "Pay salary"}
                      </button>
                    )}
                    {canEdit && s.active && s.salary === 0 && (
                      <button onClick={() => setEditing(s)} className={cn(btn.primary, "flex-1")}>
                        Set salary
                      </button>
                    )}
                    {canEdit && s.active && sum.status !== "PAID" && (
                      <button onClick={() => setExtraFor(s)} className={btn.secondary}>
                        <Gift className="size-4" aria-hidden /> Bonus / extra
                      </button>
                    )}
                    <button onClick={() => setDetailsFor(s)} className={btn.secondary}>
                      Details
                    </button>
                    {canEdit && (
                      <button onClick={() => setEditing(s)} className={btn.secondary} aria-label={`Edit ${s.name}`}>
                        <Pencil className="size-4" aria-hidden />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <Pagination {...pager.props} className="bg-white" />
        </Card>
      )}

      {editing && <StaffModal staff={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {extraFor && <ExtraModal staff={extraFor} month={month} onClose={() => setExtraFor(null)} />}
      {payFor && <PayModal staff={payFor} month={month} onClose={() => setPayFor(null)} />}
      {detailsFor && (
        <DetailsModal
          staff={staff.find((s) => s.id === detailsFor.id) ?? detailsFor}
          month={month}
          canEdit={canEdit}
          onPay={() => {
            setPayFor(detailsFor);
            setDetailsFor(null);
          }}
          onAddExtra={() => {
            setExtraFor(detailsFor);
            setDetailsFor(null);
          }}
          onClose={() => setDetailsFor(null)}
        />
      )}
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-apptext-secondary">{label}</dt>
      <dd className={cn("tabular-nums text-apptext-primary", tone)}>{value}</dd>
    </div>
  );
}

/* ------------------------- Add / edit staff ------------------------ */

function StaffModal({ staff, onClose }: { staff: Staff | null; onClose: () => void }) {
  const { saveStaff } = useFinance();
  const { notify } = useAppStore();
  const [name, setName] = useState(staff?.name ?? "");
  const [kind, setKind] = useState<StaffKind>(staff?.kind ?? "OFFICE");
  const [role, setRole] = useState(staff?.role ?? "");
  const [phone, setPhone] = useState(staff?.phone ?? "");
  const [salary, setSalary] = useState(staff?.salary ?? 0);
  const [joinedOn, setJoinedOn] = useState(staff?.joinedOn || new Date().toISOString().slice(0, 10));
  const [active, setActive] = useState(staff?.active ?? true);
  const fromDelivery = Boolean(staff?.riderId);
  const valid = name.trim().length >= 2 && salary > 0;

  const save = () => {
    saveStaff({
      id: staff?.id,
      riderId: staff?.riderId,
      name: name.trim(),
      kind,
      role: role.trim() || (kind === "RIDER" ? "Rider" : "Staff"),
      phone: phone.trim(),
      salary,
      joinedOn,
      active,
    });
    notify(staff ? `${name.trim()} updated.` : `${name.trim()} added to payroll.`);
    onClose();
  };

  return (
    <Modal
      title={staff ? "Edit staff" : "Add staff"}
      subtitle={fromDelivery ? "This rider comes from Rider management." : "Anyone who gets a salary: office staff or rider."}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button disabled={!valid} onClick={save} className={btn.primary}>
            {staff ? "Save changes" : "Add staff"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Staff type">
          {(
            [
              { id: "OFFICE", label: "Office staff", icon: BriefcaseBusiness, tone: "border-sky-300 bg-sky-50 text-sky-800" },
              { id: "RIDER", label: "Rider / driver", icon: Bike, tone: "border-emerald-300 bg-emerald-50 text-emerald-800" },
            ] as const
          ).map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={kind === o.id}
              disabled={fromDelivery}
              onClick={() => setKind(o.id)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-lg border px-3 py-3 text-sm font-medium transition disabled:cursor-not-allowed",
                kind === o.id ? o.tone : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              <o.icon className="size-4" aria-hidden /> {o.label}
            </button>
          ))}
        </div>
        <Field label="Full name">{(id) => <input id={id} value={name} disabled={fromDelivery} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="e.g. Rahim Uddin" />}</Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Job title">{(id) => <input id={id} value={role} onChange={(e) => setRole(e.target.value)} className={inputClass} placeholder={kind === "RIDER" ? "Rider" : "e.g. Store Keeper"} />}</Field>
          <Field label="Phone">{(id) => <input id={id} value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} placeholder="01XXXXXXXXX" />}</Field>
          <Field label="Monthly salary (৳)" hint="Basic salary paid every month">
            {(id) => <input id={id} type="number" min={0} value={salary || ""} onChange={(e) => setSalary(Number(e.target.value) || 0)} className={cn(inputClass, "tabular-nums")} />}
          </Field>
          <Field label="Joining date">{(id) => <input id={id} type="date" value={joinedOn} onChange={(e) => setJoinedOn(e.target.value)} className={inputClass} />}</Field>
        </div>
        {staff && <Switch checked={active} onChange={setActive} label="Active" description="Turn off when this person leaves. Their history stays." />}
      </div>
    </Modal>
  );
}

/* ----------------------- Bonus / extra / cut ----------------------- */

function ExtraModal({ staff, month, onClose }: { staff: Staff; month: string; onClose: () => void }) {
  const { addPayItem } = useFinance();
  const { notify } = useAppStore();
  const [kind, setKind] = useState<PayItemKind>("BONUS");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState(0);
  const k = payItemKind(kind);

  return (
    <Modal
      title="Add bonus or extra"
      subtitle={`${staff.name} · ${monthLabel(month)}`}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button
            disabled={amount <= 0}
            onClick={() => {
              addPayItem({ staffId: staff.id, month, kind, note: note.trim() || k.label, amount });
              notify(`${k.label} added for ${staff.name}.`);
              onClose();
            }}
            className={btn.primary}
          >
            <Plus className="size-4" aria-hidden /> Add
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {PAY_ITEM_KINDS.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={kind === o.id}
              onClick={() => setKind(o.id)}
              className={cn(
                "rounded-lg border px-3 py-2 text-left text-sm transition",
                kind === o.id
                  ? o.adds
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-rose-300 bg-rose-50 text-rose-800"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              <span className="block font-medium">
                {o.adds ? "+" : "−"} {o.label}
              </span>
            </button>
          ))}
        </div>
        <p className={cn("rounded-lg px-3 py-2 text-xs", k.adds ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800")}>
          {k.adds ? "Adds to" : "Cuts from"} this month&apos;s pay. {k.hint}.
        </p>
        <Field label="Amount (৳)">{(id) => <input id={id} type="number" min={0} autoFocus value={amount || ""} onChange={(e) => setAmount(Number(e.target.value) || 0)} className={cn(inputClass, "tabular-nums")} />}</Field>
        <Field label="Note (optional)">{(id) => <input id={id} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder={k.hint} />}</Field>
      </div>
    </Modal>
  );
}

/* ------------------------------ Pay (Full or Partial) -------------- */

function PayModal({ staff, month, onClose }: { staff: Staff; month: string; onClose: () => void }) {
  const { summaryFor, paySalary } = useFinance();
  const [paidFrom, setPaidFrom] = useState<PaidFrom>(staff.kind === "RIDER" ? "bKash" : "Cash till");
  const sum = summaryFor(staff.id, month);
  const [amount, setAmount] = useState<string>(String(sum.remaining));
  const payNum = Math.round((Number(amount) || 0) * 100) / 100;
  const afterRemaining = Math.max(0, Math.round((sum.remaining - payNum) * 100) / 100);
  const valid = payNum > 0 && payNum <= sum.remaining + 0.01;
  const isPartial = valid && afterRemaining > 0;

  return (
    <Modal
      title={sum.status === "PARTIAL" ? "Pay remaining salary" : "Pay salary"}
      subtitle={`${staff.name} · ${monthLabel(month)}`}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button
            disabled={!valid}
            onClick={() => {
              paySalary(staff.id, month, paidFrom, payNum);
              onClose();
            }}
            className={btn.success}
          >
            <Banknote className="size-4" aria-hidden /> {isPartial ? `Pay partial ${formatCurrency(payNum)}` : `Pay ${formatCurrency(payNum)}`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <dl className="space-y-1.5 rounded-xl bg-slate-50 p-4 text-sm">
          <Row label="Monthly salary" value={formatCurrency(sum.salary)} />
          {sum.items.map((i) => {
            const k = payItemKind(i.kind);
            return <Row key={i.id} label={`${k.label}: ${i.note}`} value={`${k.adds ? "+" : "−"} ${formatCurrency(i.amount)}`} tone={k.adds ? "text-emerald-700" : "text-rose-600"} />;
          })}
          <div className="flex items-center justify-between border-t border-slate-200 pt-2">
            <dt className="font-semibold">Net pay</dt>
            <dd className="font-bold tabular-nums">{formatCurrency(sum.net)}</dd>
          </div>
          {sum.paidTotal > 0 && <Row label="Already paid" value={`− ${formatCurrency(sum.paidTotal)}`} tone="font-medium text-emerald-700" />}
          <div className="flex items-center justify-between border-t border-slate-200 pt-2">
            <dt className="font-semibold text-amber-800">Remaining due</dt>
            <dd className="text-lg font-bold tabular-nums text-amber-800">{formatCurrency(sum.remaining)}</dd>
          </div>
        </dl>

        <Field label="Amount to pay now (৳)" hint={payNum > sum.remaining + 0.01 ? `Cannot exceed ${formatCurrency(sum.remaining)}` : "Enter a lower amount for a partial payment."}>
          {(id) => (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  id={id}
                  type="number"
                  min={1}
                  max={sum.remaining}
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={cn(inputClass, "tabular-nums")}
                />
                <button type="button" onClick={() => setAmount(String(sum.remaining))} className={btn.secondary}>
                  Full
                </button>
                {sum.remaining >= 2 && (
                  <button type="button" onClick={() => setAmount(String(Math.round(sum.remaining / 2)))} className={btn.secondary}>
                    Half
                  </button>
                )}
              </div>
              {valid && (
                <p className={cn("text-xs font-medium", isPartial ? "text-sky-700" : "text-emerald-700")}>
                  {isPartial ? `Partial payment · Remaining after this: ${formatCurrency(afterRemaining)}` : "Full remaining balance will be cleared."}
                </p>
              )}
            </div>
          )}
        </Field>

        <Field label="Pay from">
          {(id) => (
            <FormSelect id={id} value={paidFrom} onChange={(e) => setPaidFrom(e.target.value as PaidFrom)} className={inputClass}>
              {PAID_FROM.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </FormSelect>
          )}
        </Field>
      </div>
    </Modal>
  );
}

/* ---------------------------- Details ----------------------------- */

function DetailsModal({
  staff,
  month,
  canEdit,
  onPay,
  onAddExtra,
  onClose,
}: {
  staff: Staff;
  month: string;
  canEdit: boolean;
  onPay: () => void;
  onAddExtra: () => void;
  onClose: () => void;
}) {
  const { summaryFor, removePayItem, payments, undoPayment } = useFinance();
  const sum = summaryFor(staff.id, month);
  const history = payments.filter((p) => p.staffId === staff.id).sort((a, b) => b.month.localeCompare(a.month) || b.paidOn.localeCompare(a.paidOn));
  const pager = usePagination(history, { itemLabel: "payments", resetKey: [staff.id] });

  return (
    <Modal title={staff.name} subtitle={`${staff.role}${staff.joinedOn ? ` · joined ${formatDay(staff.joinedOn)}` : ""}`} onClose={onClose} size="lg">
      <div className="space-y-5">
        <section className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-indigo-900">{monthLabel(month)}</h3>
            <div className="flex items-center gap-2">
              {canEdit && sum.status !== "PAID" && (
                <button onClick={onAddExtra} className={btn.small}>
                  <Plus className="size-3.5" aria-hidden /> Add bonus / extra
                </button>
              )}
              {canEdit && staff.active && sum.remaining > 0 && staff.salary > 0 && (
                <button onClick={onPay} className={cn(btn.small, "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700")}>
                  <Banknote className="size-3.5" aria-hidden /> {sum.status === "PARTIAL" ? "Pay remaining" : "Pay salary"}
                </button>
              )}
            </div>
          </div>

          <dl className="mb-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white px-3 py-2">
              <dt className="text-[11px] text-apptext-secondary">Net pay</dt>
              <dd className="text-base font-bold tabular-nums text-apptext-primary">{formatCurrency(sum.net)}</dd>
            </div>
            <div className="rounded-lg bg-emerald-50 px-3 py-2">
              <dt className="text-[11px] text-emerald-700">Total paid</dt>
              <dd className="text-base font-bold tabular-nums text-emerald-800">{formatCurrency(sum.paidTotal)}</dd>
            </div>
            <div className="rounded-lg bg-amber-50 px-3 py-2">
              <dt className="text-[11px] text-amber-800">Remaining due</dt>
              <dd className="text-base font-bold tabular-nums text-amber-900">{formatCurrency(sum.remaining)}</dd>
            </div>
          </dl>

          <ul className="space-y-1.5 text-sm">
            <li className="flex justify-between rounded-lg bg-white/80 px-3 py-2">
              <span>Monthly salary</span>
              <span className="tabular-nums">{formatCurrency(sum.salary)}</span>
            </li>
            {sum.items.map((i) => {
              const k = payItemKind(i.kind);
              return (
                <li key={i.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-3 py-2">
                  <span>
                    <span className={cn("font-medium", k.adds ? "text-emerald-700" : "text-rose-600")}>{k.label}</span>
                    <span className="text-apptext-secondary"> · {i.note}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className={cn("tabular-nums", k.adds ? "text-emerald-700" : "text-rose-600")}>
                      {k.adds ? "+" : "−"} {formatCurrency(i.amount)}
                    </span>
                    {canEdit && sum.status !== "PAID" && (
                      <button onClick={() => removePayItem(i.id)} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Remove">
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>

          {sum.payments.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <p className="text-xs font-semibold text-indigo-900">Payments this month ({sum.payments.length})</p>
              {sum.payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-emerald-100/70 px-3 py-2 text-xs text-emerald-900">
                  <span>
                    <strong>{formatCurrency(p.amount)}</strong> · {formatDay(p.paidOn)} · {p.paidFrom} · by {p.by}
                  </span>
                  {canEdit && (
                    <button onClick={() => undoPayment(p.id)} className={btn.small}>
                      <Undo2 className="size-3.5" aria-hidden /> Undo
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section>
          <h3 className="mb-2 font-semibold text-apptext-primary">Complete salary history ({history.length})</h3>
          {history.length === 0 ? (
            <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-apptext-secondary">No salary paid yet.</p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <ul className="divide-y divide-slate-100 text-sm">
                {pager.items.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                    <span className="min-w-0">
                      <span className="font-medium">{monthLabel(p.month)}</span>
                      <span className="text-xs text-apptext-secondary">
                        {" "}
                        · {formatDay(p.paidOn)} · {p.paidFrom} · by {p.by}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="font-semibold tabular-nums text-emerald-700">{formatCurrency(p.amount)}</span>
                      {canEdit && (
                        <button onClick={() => undoPayment(p.id)} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Undo payment" aria-label="Undo payment">
                          <Undo2 className="size-3.5" aria-hidden />
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <Pagination {...pager.props} />
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
