"use client";

import React from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import type { PurchaseOrder } from "@/lib/types";
import { lineAmount, poLabel, poTotals } from "@/lib/purchases";
import { formatBase, formatDay } from "@/lib/inventory";
import { qtyText } from "@/lib/units";
import { formatCurrency } from "@/lib/utils";
import { Modal, btn } from "@/components/ui";
import { useAppStore } from "@/lib/store/AppStore";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "./PurchaseProvider";

function PurchaseOrderDocument({ po }: { po: PurchaseOrder }) {
  const { settings } = useAppStore();
  const { supplierById, warehouseById, itemById } = useInventory();
  const { payments } = usePurchases();
  const c = settings.company;
  const s = supplierById[po.supplierId];
  const w = warehouseById[po.warehouseId];
  const t = poTotals(po, payments);

  return (
    <div className="mx-auto w-full max-w-[794px] bg-white p-8 text-[12px] leading-relaxed text-slate-800">
      <div className="flex items-start justify-between gap-6 border-b-2 border-brand-primary pb-4">
        <div>
          <p className="text-xl font-bold text-brand-primary">{c.tradeName}</p>
          <p className="text-xs font-medium text-slate-700">{c.legalName}</p>
          <p className="mt-1 text-xs text-slate-600">{c.address}</p>
          <p className="text-xs text-slate-600">
            {c.phone} · {c.email}
          </p>
          <p className="text-[11px] text-slate-500">
            Drug licence {c.drugLicenseNo} · BIN {c.binNo}
          </p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold uppercase tracking-wide text-slate-900">Purchase order</p>
          <p className="font-mono text-sm font-semibold text-brand-primary">{poLabel(po)}</p>
          <p className="mt-1 text-xs text-slate-600">Date: {formatDay(po.orderDate)}</p>
          <p className="text-xs text-slate-600">Deliver by: {formatDay(po.expectedDate)}</p>
          {po.supplierRef && <p className="text-xs text-slate-600">Your ref: {po.supplierRef}</p>}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Supplier</p>
          <p className="font-semibold text-slate-900">{s?.companyName ?? s?.name}</p>
          <p className="text-xs text-slate-600">{s?.name}</p>
          <p className="text-xs text-slate-600">{s?.address}</p>
          <p className="text-xs text-slate-600">
            {s?.contactPerson} · {s?.phone}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Deliver to</p>
          <p className="font-semibold text-slate-900">{w?.name}</p>
          <p className="text-xs text-slate-600">{w?.address}</p>
          <p className="text-xs text-slate-600">Receiving: {w?.managerName}</p>
          <p className="mt-1 text-xs text-slate-600">
            Payment terms: {po.paymentTermsDays === 0 ? "on delivery" : `${po.paymentTermsDays} days after delivery`}
          </p>
        </div>
      </div>

      <table className="mt-5 w-full border-collapse text-left">
        <thead>
          <tr className="border-y border-slate-300 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-600">
            <th className="px-2 py-1.5">#</th>
            <th className="px-2 py-1.5">Product</th>
            <th className="px-2 py-1.5 text-right">Quantity</th>
            <th className="px-2 py-1.5 text-right">Rate</th>
            <th className="px-2 py-1.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {po.lines.map((l, i) => {
            const item = itemById[l.itemId];
            return (
              <tr key={l.id} className="border-b border-slate-200 align-top">
                <td className="px-2 py-1.5 text-slate-500">{i + 1}</td>
                <td className="px-2 py-1.5">
                  <p className="font-medium text-slate-900">{item?.name}</p>
                  <p className="text-[11px] text-slate-500">
                    {item?.genericName} · {item?.sku}
                  </p>
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">
                  {qtyText(l.quantity, l.unitName)}
                  {item && l.factor > 1 && <p className="text-[11px] text-slate-500">{formatBase(l.quantity * l.factor, item)}</p>}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">{formatCurrency(l.rate)}</td>
                <td className="px-2 py-1.5 text-right font-medium tabular-nums">{formatCurrency(lineAmount(l))}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4} className="px-2 pt-3 text-right font-semibold">
              Order total
            </td>
            <td className="px-2 pt-3 text-right text-base font-bold tabular-nums text-brand-primary">{formatCurrency(t.ordered)}</td>
          </tr>
        </tfoot>
      </table>

      {po.note && (
        <p className="mt-4 rounded border border-slate-200 bg-slate-50 p-2 text-xs">
          <span className="font-semibold">Note: </span>
          {po.note}
        </p>
      )}

      <ul className="mt-4 list-disc space-y-0.5 pl-5 text-[11px] text-slate-600">
        <li>Please quote {poLabel(po)} on your invoice and delivery challan.</li>
        <li>Each carton must show batch number, manufacturing and expiry date. Minimum 12 months shelf life on delivery.</li>
        <li>Cold-chain items must arrive at 2–8°C with a temperature log.</li>
      </ul>

      <div className="mt-14 grid grid-cols-2 gap-10 text-center text-xs text-slate-600">
        <div className="border-t border-slate-400 pt-1">Prepared by · {po.createdBy.split(" (")[0]}</div>
        <div className="border-t border-slate-400 pt-1">Authorised signature</div>
      </div>
    </div>
  );
}

export function PurchaseOrderPrintModal({ po, onClose }: { po: PurchaseOrder; onClose: () => void }) {
  return (
    <>
      <Modal
        title={`Purchase order ${poLabel(po)}`}
        subtitle="Print it or save as PDF to send to the supplier."
        size="xl"
        onClose={onClose}
        footer={
          <>
            <button className={btn.secondary} onClick={onClose}>
              Close
            </button>
            <button className={btn.primary} onClick={() => window.print()}>
              <Printer className="size-4" aria-hidden />
              Print / save PDF
            </button>
          </>
        }
      >
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-2 sm:p-4">
          <div className="shadow-sm">
            <PurchaseOrderDocument po={po} />
          </div>
        </div>
      </Modal>
      {typeof document !== "undefined" &&
        createPortal(
          <div id="po-print-root" className="print-area hidden bg-white print:block">
            <style>{`@page { size: A4; margin: 10mm; } @media print { body > *:not(#po-print-root) { display: none !important; } }`}</style>
            <PurchaseOrderDocument po={po} />
          </div>,
          document.body
        )}
    </>
  );
}
