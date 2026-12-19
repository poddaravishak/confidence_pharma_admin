"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlarmClock, Banknote, CalendarClock, Download, Eye, HandCoins, MessageCircle, Pencil, ShieldAlert, UserPlus, Users, Wallet } from "lucide-react";
import { Order } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { formatDay } from "@/lib/inventory";
import { OPS_TODAY } from "@/lib/db/operations-data";
import { useAppStore } from "@/lib/store/AppStore";
import { Badge, btn, Card, EmptyState, FilterPills, PageHeader, SearchInput, StatCard } from "@/components/ui";
import { FormSelect } from "@/components/ui/select";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { buildAccount, CUSTOMER_TYPE_LABEL, CustomerAccount, initials, STATUS_STYLE } from "@/components/receivables/account";
import { CollectDueModal } from "@/components/receivables/CollectDueModal";
import { CustomerFormModal } from "@/components/receivables/CustomerFormModal";

type Filter = "all" | "due" | "overdue" | "limit" | "clear";
type Sort = "due" | "name" | "recent" | "oldest";

const BUCKETS = [
  { id: "0-30", label: "0–30 days", min: 0, max: 30, tone: "bg-emerald-400" },
  { id: "31-60", label: "31–60 days", min: 31, max: 60, tone: "bg-amber-400" },
  { id: "61-90", label: "61–90 days", min: 61, max: 90, tone: "bg-orange-500" },
  { id: "90+", label: "Over 90 days", min: 91, max: Infinity, tone: "bg-rose-500" },
] as const;

export default function ReceivablesPage() {
  const { customers, orders, creditNotes, customerPayments, can } = useAppStore();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("due");
  const [sort, setSort] = useState<Sort>("due");
  const router = useRouter();
  const [editId, setEditId] = useState<string | "new" | null>(null);
  const [collect, setCollect] = useState<{ customerId: string; order?: Order } | null>(null);

  const canCollect = can("accounts", "create");
  const canAdd = can("customers", "create") || can("accounts", "create");
  const canEdit = can("customers", "edit") || can("accounts", "edit");

  const accounts = useMemo(
    () => customers.map((c) => buildAccount(c, orders, creditNotes, customerPayments)),
    [customers, orders, creditNotes, customerPayments]
  );
  const byId = useMemo(() => Object.fromEntries(accounts.map((a) => [a.customer.id, a])), [accounts]);

  const counts = {
    all: accounts.length,
    due: accounts.filter((a) => a.totalDue > 0).length,
    overdue: accounts.filter((a) => a.status === "OVERDUE" || (a.status === "OVER_LIMIT" && a.oldestDueDays > 30)).length,
    limit: accounts.filter((a) => a.status === "OVER_LIMIT").length,
    clear: accounts.filter((a) => a.totalDue <= 0).length,
  };

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return accounts
      .filter((a) => {
        if (filter === "due" && a.totalDue <= 0) return false;
        if (filter === "overdue" && !(a.totalDue > 0 && a.oldestDueDays > 30)) return false;
        if (filter === "limit" && a.status !== "OVER_LIMIT") return false;
        if (filter === "clear" && a.totalDue > 0) return false;
        if (!q) return true;
        const c = a.customer;
        return (
          c.businessName.toLowerCase().includes(q) ||
          c.ownerName.toLowerCase().includes(q) ||
          c.address.fullAddress.toLowerCase().includes(q) ||
          (digits.length >= 3 && c.phone.replace(/\D/g, "").includes(digits))
        );
      })
      .sort((a, b) => {
        if (sort === "name") return a.customer.businessName.localeCompare(b.customer.businessName);
        if (sort === "recent") return (b.lastPurchase?.at ?? "").localeCompare(a.lastPurchase?.at ?? "");
        if (sort === "oldest") return b.oldestDueDays - a.oldestDueDays || b.totalDue - a.totalDue;
        return b.totalDue - a.totalDue || a.customer.businessName.localeCompare(b.customer.businessName);
      });
  }, [accounts, query, filter, sort]);

  const pager = usePagination(list, { itemLabel: "customers", resetKey: [query, filter, sort] });

  // Header numbers
  const grand = accounts.reduce((s, a) => s + a.totalDue, 0);
  const over30 = accounts.filter((a) => a.totalDue > 0 && a.oldestDueDays > 30).reduce((s, a) => s + a.totalDue, 0);
  const collectedToday = accounts.flatMap((a) => a.payments).filter((p) => p.at.slice(0, 10) >= OPS_TODAY).reduce((s, p) => s + p.amount, 0);
  const aging = BUCKETS.map((b) => {
    let total = 0;
    for (const a of accounts) {
      // Previous balances are older than any recorded invoice: count them as 31–60 days.
      if (a.openingLeft > 0 && b.id === "31-60") total += a.openingLeft;
      for (const p of a.purchases) {
        const d = Math.max(0, Math.floor((new Date(`${OPS_TODAY}T12:00:00+06:00`).getTime() - new Date(p.at).getTime()) / 86400000));
        if (p.due > 0 && d >= b.min && d <= b.max) total += p.due;
      }
    }
    return { ...b, total };
  });
  const agingTotal = aging.reduce((s, b) => s + b.total, 0);

  const exportCsv = () => {
    const rows = [
      ["Customer", "Owner", "Phone", "Credit limit", "Total bought", "Total paid", "Current due", "Oldest due (days)", "Last purchase", "Last payment"],
      ...list.map((a) => [
        a.customer.businessName,
        a.customer.ownerName,
        a.customer.phone,
        a.customer.creditLimit,
        a.totalBought,
        a.totalPaid,
        a.totalDue,
        a.oldestDueDays,
        a.lastPurchase ? formatDay(a.lastPurchase.at) : "",
        a.lastPayment ? formatDay(a.lastPayment.at) : "",
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "customer-dues.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const collecting = collect ? byId[collect.customerId] : null;
  const editingCustomer = editId && editId !== "new" ? byId[editId]?.customer : undefined;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customer dues"
        description="Who owes money, what they bought on credit, and every payment they made."
        actions={
          <>
            {can("accounts", "export") && (
              <button onClick={exportCsv} className={btn.secondary}>
                <Download className="size-4" aria-hidden /> Export
              </button>
            )}
            {canAdd && (
              <button onClick={() => setEditId("new")} className={btn.primary}>
                <UserPlus className="size-4" aria-hidden /> Add customer
              </button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total to collect" value={formatCurrency(grand)} hint={`${counts.due} customers owe money`} icon={Wallet} tone="blue" onClick={() => setFilter("due")} active={filter === "due"} />
        <StatCard label="Due over 30 days" value={formatCurrency(over30)} hint={`${counts.overdue} customers · follow up`} icon={AlarmClock} tone="amber" onClick={() => setFilter("overdue")} active={filter === "overdue"} />
        <StatCard label="Over credit limit" value={counts.limit} hint="Stop new credit sales" icon={ShieldAlert} tone="rose" onClick={() => setFilter("limit")} active={filter === "limit"} />
        <StatCard label="Collected today" value={formatCurrency(collectedToday)} hint="Office, rider and online" icon={HandCoins} tone="green" />
      </div>

      {agingTotal > 0 && (
        <Card className="p-4">
          <p className="mb-2 text-sm font-semibold text-apptext-primary">How old is the due money?</p>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Due money by age">
            {aging.map((b) => (
              <div key={b.id} className={b.tone} style={{ width: `${(b.total / agingTotal) * 100}%` }} />
            ))}
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {aging.map((b) => (
              <div key={b.id}>
                <dt className="flex items-center gap-1.5 text-xs text-apptext-secondary">
                  <span className={cn("size-2 rounded-full", b.tone)} /> {b.label}
                </dt>
                <dd className="font-semibold tabular-nums">{formatCurrency(b.total)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}

      <div className="rounded-2xl bg-slate-50/80 p-3 ring-1 ring-slate-200/70 sm:p-4">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <FilterPills
            label="Filter customers"
            value={filter}
            onChange={setFilter}
            options={[
              { id: "due", label: "Has due", count: counts.due },
              { id: "overdue", label: "Over 30 days", count: counts.overdue },
              { id: "limit", label: "Over limit", count: counts.limit },
              { id: "clear", label: "All paid", count: counts.clear },
              { id: "all", label: "All customers", count: counts.all },
            ]}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput value={query} onChange={setQuery} placeholder="Search name, phone or area" className="sm:w-64" />
            <FormSelect
              aria-label="Sort customers"
              value={sort}
              onValueChange={(v) => setSort(v as Sort)}
              className="sm:w-48"
              options={[
                { value: "due", label: "Highest due first" },
                { value: "oldest", label: "Oldest due first" },
                { value: "recent", label: "Recently bought" },
                { value: "name", label: "Name A–Z" },
              ]}
            />
          </div>
        </div>

        {list.length === 0 ? (
          <Card>
            <EmptyState
              icon={Users}
              title={query ? "No customer matches your search" : filter === "due" ? "No one owes money right now" : "No customers here"}
              description={query ? "Try another name or phone number." : undefined}
              action={
                canAdd && !query ? (
                  <button onClick={() => setEditId("new")} className={btn.primary}>
                    <UserPlus className="size-4" aria-hidden /> Add customer
                  </button>
                ) : undefined
              }
            />
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {pager.items.map((a) => (
              <CustomerCard
                key={a.customer.id}
                account={a}
                canCollect={canCollect}
                canEdit={canEdit}
                onEdit={() => setEditId(a.customer.id)}
                onCollect={() => setCollect({ customerId: a.customer.id })}
              />
            ))}
          </div>
        )}
        <Pagination {...pager.props} className="mt-3 rounded-xl bg-white" />
      </div>

      {collecting && <CollectDueModal account={collecting} order={collect?.order} onClose={() => setCollect(null)} />}
      {editId && (
        <CustomerFormModal
          customer={editingCustomer}
          onClose={() => setEditId(null)}
          onSaved={(c) => {
            if (editId === "new") router.push(`/accounts/receivables/${encodeURIComponent(c.id)}`);
          }}
        />
      )}
    </div>
  );
}

function CustomerCard({
  account: a,
  canCollect,
  canEdit,
  onEdit,
  onCollect,
}: {
  account: CustomerAccount;
  canCollect: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onCollect: () => void;
}) {
  const c = a.customer;
  const st = STATUS_STYLE[a.status];
  const pct = Math.min(100, a.limitUsedPct);
  const href = `/accounts/receivables/${encodeURIComponent(c.id)}`;
  const remind = `Dear ${c.businessName}, your outstanding balance with Confidence Pharma is ${formatCurrency(a.totalDue)}. Thank you.`;

  return (
    <article className={cn("flex flex-col rounded-2xl border p-4 shadow-sm transition hover:shadow-md", st.card)}>
      <div className="flex items-start gap-3">
        <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl bg-white text-sm font-bold shadow-sm", st.accent)}>{initials(c.businessName)}</span>
        <div className="min-w-0 flex-1">
          <Link href={href} className="line-clamp-2 font-semibold leading-snug text-apptext-primary hover:underline">
            {c.businessName}
          </Link>
          <p className="truncate text-xs text-apptext-secondary">
            {c.ownerName} · {CUSTOMER_TYPE_LABEL[c.customerType]}
          </p>
        </div>
        <Badge className={st.badge}>{st.label}</Badge>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-apptext-secondary">Current due</p>
          <p className={cn("text-2xl font-bold tabular-nums", a.totalDue > 0 ? st.accent : "text-emerald-700")}>{formatCurrency(a.totalDue)}</p>
        </div>
        {a.totalDue > 0 && a.oldestDueDays > 0 && (
          <p className="rounded-lg bg-white/80 px-2 py-1 text-xs font-medium text-apptext-secondary">
            Oldest <span className="tabular-nums text-apptext-primary">{a.oldestDueDays}</span> days
          </p>
        )}
      </div>

      {c.creditLimit > 0 ? (
        <div className="mt-3">
          <div className="h-1.5 overflow-hidden rounded-full bg-white">
            <div className={cn("h-full rounded-full", pct >= 100 ? "bg-rose-500" : pct >= 80 ? "bg-amber-500" : "bg-brand-blue")} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-xs text-apptext-secondary">
            {a.limitUsedPct}% of {formatCurrency(c.creditLimit)} credit limit used
          </p>
        </div>
      ) : (
        <p className="mt-3 text-xs text-apptext-secondary">Cash-only customer (no credit limit)</p>
      )}

      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl bg-white/80 p-2.5">
          <dt className="flex items-center gap-1 text-apptext-secondary">
            <CalendarClock className="size-3.5" aria-hidden /> Last bought
          </dt>
          <dd className="mt-0.5 font-medium text-apptext-primary">
            {a.lastPurchase ? (
              <>
                {formatDay(a.lastPurchase.at)} <span className="tabular-nums text-apptext-secondary">· {formatCurrency(a.lastPurchase.total)}</span>
              </>
            ) : (
              "No purchase yet"
            )}
          </dd>
        </div>
        <div className="rounded-xl bg-white/80 p-2.5">
          <dt className="flex items-center gap-1 text-apptext-secondary">
            <HandCoins className="size-3.5" aria-hidden /> Last paid
          </dt>
          <dd className="mt-0.5 font-medium text-apptext-primary">
            {a.lastPayment ? (
              <>
                {formatDay(a.lastPayment.at)} <span className="tabular-nums text-apptext-secondary">· {formatCurrency(a.lastPayment.amount)}</span>
              </>
            ) : (
              "No payment yet"
            )}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/80 pt-3">
        <Link href={href} className={cn(btn.secondary, "flex-1")}>
          <Eye className="size-4" aria-hidden /> Details
        </Link>
        {canCollect && a.collectable > 0 && (
          <button onClick={onCollect} className={cn(btn.success, "flex-1")}>
            <Banknote className="size-4" aria-hidden /> Collect
          </button>
        )}
        {canEdit && (
          <button onClick={onEdit} className={btn.secondary} aria-label={`Edit ${c.businessName}`} title="Edit customer">
            <Pencil className="size-4" aria-hidden />
          </button>
        )}
        {a.totalDue > 0 && (
          <a
            href={`https://wa.me/${(c.whatsappNumber ?? c.phone).replace(/\D/g, "")}?text=${encodeURIComponent(remind)}`}
            target="_blank"
            rel="noreferrer"
            className={btn.secondary}
            aria-label={`Send WhatsApp reminder to ${c.businessName}`}
            title="Send due reminder on WhatsApp"
          >
            <MessageCircle className="size-4 text-emerald-600" aria-hidden />
          </a>
        )}
      </div>
    </article>
  );
}
