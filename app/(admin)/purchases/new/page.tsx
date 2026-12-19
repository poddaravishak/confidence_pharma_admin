"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { EasyPurchaseOrder } from "@/components/purchases/EasyPurchaseOrder";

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
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        breadcrumb={
          <Link href="/purchases" className="hover:text-brand-primary">
            Purchase orders
          </Link>
        }
        title="New purchase"
        description="Three easy steps: choose the supplier, add medicines, place the order."
      />
      <EasyPurchaseOrder initialSupplierId={supplier} />
    </div>
  );
}
