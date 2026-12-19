"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, UserX } from "lucide-react";
import { Order } from "@/lib/types";
import { useAppStore } from "@/lib/store/AppStore";
import { btn, Card, EmptyState, PageHeader } from "@/components/ui";
import { buildAccount } from "@/components/receivables/account";
import { CustomerDetails } from "@/components/receivables/CustomerDetails";
import { CollectDueModal } from "@/components/receivables/CollectDueModal";
import { CustomerFormModal } from "@/components/receivables/CustomerFormModal";

export default function CustomerDuePage() {
  const id = decodeURIComponent(String(useParams<{ customerId: string }>()?.customerId ?? ""));
  const { customers, orders, creditNotes, customerPayments, can } = useAppStore();
  const [editing, setEditing] = useState(false);
  const [collect, setCollect] = useState<{ order?: Order } | null>(null);

  const customer = customers.find((c) => c.id === id);
  const account = useMemo(
    () => (customer ? buildAccount(customer, orders, creditNotes, customerPayments) : null),
    [customer, orders, creditNotes, customerPayments]
  );

  const back = (
    <Link href="/accounts/receivables" className="inline-flex items-center gap-1 hover:text-brand-primary">
      <ArrowLeft className="size-3.5" aria-hidden /> Customer dues
    </Link>
  );

  if (!account) {
    return (
      <div className="space-y-5">
        <PageHeader breadcrumb={back} title="Customer not found" />
        <Card>
          <EmptyState
            icon={UserX}
            title="This customer does not exist"
            description="It may have been added before the page was reloaded. Demo data resets on reload."
            action={
              <Link href="/accounts/receivables" className={btn.primary}>
                Back to customer dues
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader breadcrumb={back} title="Customer details" description="Everything this customer bought, paid and still owes." />

      <CustomerDetails
        account={account}
        canCollect={can("accounts", "create")}
        canEdit={can("customers", "edit") || can("accounts", "edit")}
        onEdit={() => setEditing(true)}
        onCollect={(order) => setCollect({ order })}
      />

      {collect && <CollectDueModal account={account} order={collect.order} onClose={() => setCollect(null)} />}
      {editing && <CustomerFormModal customer={account.customer} onClose={() => setEditing(false)} />}
    </div>
  );
}
