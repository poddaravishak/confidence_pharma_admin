"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { EmptyState, PageHeader, btn } from "@/components/ui";
import { PurchaseOrderForm } from "@/components/purchases/PurchaseOrderForm";
import { usePurchases } from "@/components/purchases/PurchaseProvider";

export default function EditPurchaseOrderPage() {
  const id = decodeURIComponent(String(useParams<{ id: string }>()?.id ?? ""));
  const { poById } = usePurchases();
  const po = poById[id];

  if (!po || po.status !== "DRAFT")
    return (
      <EmptyState
        title={po ? `${id} can’t be edited` : "Purchase order not found"}
        description={po ? "Only draft orders can be edited. Placed orders are fixed so the supplier and you see the same order." : undefined}
        action={
          <Link href={po ? `/purchases/${id}` : "/purchases"} className={btn.secondary}>
            Back
          </Link>
        }
      />
    );

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={
          <>
            <Link href="/purchases" className="hover:text-brand-primary">
              Purchase orders
            </Link>{" "}
            /{" "}
            <Link href={`/purchases/${id}`} className="hover:text-brand-primary">
              {id}
            </Link>
          </>
        }
        title={`Edit ${id}`}
      />
      <PurchaseOrderForm existing={po} />
    </div>
  );
}
