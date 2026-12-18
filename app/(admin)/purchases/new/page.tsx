"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { PurchaseOrderForm } from "@/components/purchases/PurchaseOrderForm";

export default function NewPurchaseOrderPage() {
  return (
    <Suspense>
      <NewPurchaseOrder />
    </Suspense>
  );
}

function NewPurchaseOrder() {
  const supplier = useSearchParams().get("supplier") ?? undefined;
  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={
          <Link href="/purchases" className="hover:text-brand-primary">
            Purchase orders
          </Link>
        }
        title="New purchase order"
        description="Save as draft to finish later, or place it once the supplier has confirmed the rates."
      />
      <PurchaseOrderForm initialSupplierId={supplier} />
    </div>
  );
}
