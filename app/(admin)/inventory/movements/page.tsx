"use client";

import { FormSelect } from "@/components/ui/select";
import React, { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight, Download, Flame } from "lucide-react";
import { StockMovementType } from "@/lib/types";
import { MOVEMENT_META, formatBase, formatDateTime, formatPacks } from "@/lib/inventory";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Card, EmptyState, FilterPills, SearchInput, StatCard, btn, inputClass } from "@/components/ui";
import { Pagination, usePagination, useServerPagination } from "@/components/ui/pagination";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { useAppSelector } from "@/lib/redux/hooks";
import { useMovementsQuery } from "@/lib/api/inventoryApi";
import { useDebounced } from "@/lib/hooks/useDebounced";
import { ConversionLadder } from "@/components/units";

type Group = "ALL" | "IN" | "OUT" | "LOSS" | "TRANSFER";

const GROUPS: Record<Exclude<Group, "ALL">, StockMovementType[]> = {
  IN: ["PURCHASE_IN", "CUSTOMER_RETURN", "ADJUSTMENT_IN"],
  OUT: ["SALE_OUT", "SUPPLIER_RETURN", "ADJUSTMENT_OUT"],
  LOSS: ["DAMAGE", "EXPIRY_DISPOSAL", "ADJUSTMENT_OUT"],
  TRANSFER: ["TRANSFER_IN", "TRANSFER_OUT"],
};

export default function MovementsPage() {
  return (
    <Suspense>
      <MovementsView />
    </Suspense>
  );
}

function MovementsView() {
  const params = useSearchParams();
  const { movements, items, itemById, batchById, warehouseById, warehouseFilter } = useInventory();
  const hasToken = useAppSelector((s) => Boolean(s.auth.accessToken));

  const [group, setGroup] = useState<Group>("ALL");
  const [itemId, setItemId] = useState(params.get("item") ?? "ALL");
  const [query, setQuery] = useState("");
  const debouncedQ = useDebounced(query, 250);

  const serverPager = useServerPagination({ itemLabel: "movements", resetKey: [group, debouncedQ, itemId, warehouseFilter] });
  const serverRes = useMovementsQuery(
    {
      ...serverPager.args,
      q: debouncedQ || undefined,
      warehouseId: warehouseFilter === "ALL" ? undefined : warehouseFilter,
      productId: itemId === "ALL" ? undefined : itemId,
      direction: group === "IN" ? "in" : group === "OUT" ? "out" : undefined,
    },
    { skip: !hasToken }
  );

  const scoped = useMemo(
    () =>
      movements
        .filter((m) => warehouseFilter === "ALL" || m.warehouseId === warehouseFilter)
        .filter((m) => itemId === "ALL" || m.itemId === itemId),
    [movements, warehouseFilter, itemId]
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scoped.filter((m) => {
      if (group !== "ALL" && !GROUPS[group].includes(m.type)) return false;
      if (!q) return true;
      const b = batchById[m.batchId];
      return [m.reference, m.performedBy, m.note ?? "", b?.batchNumber ?? "", itemById[m.itemId]?.name ?? ""].some((f) =>
        f.toLowerCase().includes(q)
      );
    });
  }, [scoped, group, query, batchById, itemById]);

  const localPager = usePagination(rows, { itemLabel: "movements", resetKey: [group, query, itemId] });
  const useServer = hasToken && Boolean(serverRes.data) && group !== "LOSS" && group !== "TRANSFER";
  const visibleRows = useServer ? serverRes.data!.items : localPager.items;
  const paginationProps = useServer ? serverPager.props(serverRes.data!.meta.total) : localPager.props;

  const totals = useMemo(() => {
    let inValue = 0;
    let outValue = 0;
    let lossValue = 0;
    for (const m of rows) {
      const v = Math.abs(m.quantity * m.unitCost);
      if (m.type === "DAMAGE" || m.type === "EXPIRY_DISPOSAL") lossValue += v;
      else if (m.quantity > 0) inValue += v;
      else outValue += v;
    }
    return { inValue, outValue, lossValue };
  }, [rows]);

  const count = (g: Group) => (g === "ALL" ? scoped.length : scoped.filter((m) => GROUPS[g].includes(m.type)).length);

  const exportCsv = () => {
    const header = ["Date", "Type", "Product", "Batch", "Warehouse", "Quantity", "Unit", "Pack breakdown", "Unit cost", "Value", "Reference", "By", "Note"];
    const lines = rows.map((m) => {
      const item = itemById[m.itemId];
      return [
        m.date,
        MOVEMENT_META[m.type].label,
        item.name,
        batchById[m.batchId]?.batchNumber ?? "",
        warehouseById[m.warehouseId].name,
        m.quantity,
        item.baseUnit,
        formatPacks(m.quantity, item),
        m.unitCost,
        (m.quantity * m.unitCost).toFixed(2),
        m.reference,
        m.performedBy,
        m.note ?? "",
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",");
    });
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "stock-movements.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:gap-4">
        <StatCard label="Stock in" value={formatCurrency(totals.inValue)} hint="Purchases, returns, found stock" icon={ArrowDownLeft} tone="green" />
        <StatCard label="Stock out" value={formatCurrency(totals.outValue)} hint="Sales, supplier returns, transfers" icon={ArrowUpRight} tone="blue" />
        <StatCard label="Losses" value={formatCurrency(totals.lossValue)} hint="Damaged and expired write-offs" icon={Flame} tone={totals.lossValue ? "rose" : "slate"} />
      </div>

      <Card className="overflow-hidden">
        <div className="space-y-3 border-b border-slate-200 p-3 sm:p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <FilterPills
              label="Movement type"
              value={group}
              onChange={setGroup}
              options={[
                { id: "ALL", label: "All", count: count("ALL") },
                { id: "IN", label: "Stock in", count: count("IN") },
                { id: "OUT", label: "Stock out", count: count("OUT") },
                { id: "LOSS", label: "Losses & adjustments", count: count("LOSS") },
                { id: "TRANSFER", label: "Transfers", count: count("TRANSFER") },
              ]}
            />
            <button onClick={exportCsv} className={btn.secondary} disabled={rows.length === 0}>
              <Download className="size-4" aria-hidden />
              Export CSV
            </button>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput value={query} onChange={setQuery} placeholder="Search reference, batch, person or note" className="flex-1" />
            <FormSelect aria-label="Product" value={itemId} onChange={(e) => setItemId(e.target.value)} className={cn(inputClass, "sm:w-64")}>
              <option value="ALL">All products</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </FormSelect>
          </div>
        </div>

        {itemId !== "ALL" && itemById[itemId] && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-surface/60 px-4 py-2.5 text-xs text-apptext-secondary sm:px-5">
            <span>Pack size</span>
            <ConversionLadder item={itemById[itemId]} />
            <span>· quantities are recorded in {itemById[itemId].baseUnit.toLowerCase()}s</span>
          </div>
        )}

        {rows.length === 0 ? (
          <EmptyState title="No movements" description="Nothing matches these filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                <tr>
                  <th className="px-4 py-2.5">When</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Product · batch</th>
                  <th className="px-3 py-2.5">Warehouse</th>
                  <th className="px-3 py-2.5 text-right">Quantity</th>
                  <th className="px-3 py-2.5 text-right">Value</th>
                  <th className="px-3 py-2.5">Reference</th>
                  <th className="px-4 py-2.5">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.map((m) => {
                  const item = itemById[m.itemId];
                  const meta = MOVEMENT_META[m.type];
                  return (
                    <tr key={m.id} className="align-top transition hover:bg-surface/60">
                      <td className="whitespace-nowrap px-4 py-3 text-apptext-secondary">{formatDateTime(m.date)}</td>
                      <td className="px-3 py-3">
                        <Badge className={meta.badge}>{meta.label}</Badge>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-apptext-primary">{item?.name ?? (m as { productName?: string }).productName ?? m.itemId}</p>
                        <p className="font-mono text-xs text-slate-500">{batchById[m.batchId]?.batchNumber ?? (m as { batchNumber?: string }).batchNumber}</p>
                        {m.note && <p className="mt-0.5 max-w-xs text-xs text-apptext-secondary">{m.note}</p>}
                      </td>
                      <td className="px-3 py-3 text-xs text-apptext-secondary">{warehouseById[m.warehouseId]?.name ?? (m as { warehouseName?: string }).warehouseName}</td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums",
                          m.quantity > 0 ? "text-emerald-700" : "text-rose-700"
                        )}
                      >
                        {m.quantity > 0 ? "+" : "−"}
                        {item ? formatBase(Math.abs(m.quantity), item) : Math.abs(m.quantity)}
                        {item && formatPacks(Math.abs(m.quantity), item) !== formatBase(Math.abs(m.quantity), item) && (
                          <span className="block text-xs font-normal text-slate-500">{formatPacks(Math.abs(m.quantity), item)}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-apptext-primary">
                        {formatCurrency(Math.abs(m.quantity * m.unitCost))}
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-brand-primary">{m.reference}</td>
                      <td className="px-4 py-3 text-xs text-apptext-secondary">{m.performedBy}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination {...paginationProps} />
      </Card>
    </>
  );
}
