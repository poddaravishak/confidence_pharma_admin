"use client";

import React from "react";
import { SearchX } from "lucide-react";
import { useSearchTermsQuery, LIVE_POLL_MS, type SearchTerm } from "@/lib/api/analyticsApi";
import { addDays, dhakaToday } from "@/lib/analytics/core";
import { apiErrorMessage } from "@/lib/api/types";
import { Badge } from "@/components/ui";
import { CardState, ChartCard, HBarList } from "@/components/analytics/primitives";

const URGENCY: Record<SearchTerm["demandUrgency"], string> = {
  HIGH: "border-rose-200 bg-rose-50 text-rose-700",
  MEDIUM: "border-amber-200 bg-amber-50 text-amber-800",
  LOW: "border-slate-200 bg-slate-50 text-slate-600",
};

/** Searches in the customer app that found nothing in the last 30 days: unmet demand to source. */
export function SearchIntelligence({ limit = 5 }: { limit?: number }) {
  const to = dhakaToday();
  const { data, isLoading, error, refetch } = useSearchTermsQuery(
    { from: addDays(to, -29), to, zero: "true", page: 1, limit, sort: "searches", order: "desc" },
    { pollingInterval: LIVE_POLL_MS }
  );
  const zero = data?.items ?? [];

  return (
    <ChartCard title="Zero-result searches" description="Last 30 days: what customers looked for and could not find" footerLink={{ href: "/analytics/searches", label: "Search analytics" }}>
      <CardState
        loading={isLoading}
        error={error ? apiErrorMessage(error, "Could not load searches.") : null}
        onRetry={refetch}
        empty={!zero.length}
        emptyText="Every search found a product."
        emptyIcon={SearchX}
        rows={limit}
      >
        <HBarList
          ranked={false}
          color="#94A3B8"
          items={zero.map((s) => ({
            id: s.query,
            label: s.query,
            value: s.searchCount,
            display: `${s.searchCount} ${s.searchCount === 1 ? "search" : "searches"}`,
            sub: <Badge className={URGENCY[s.demandUrgency]}>{s.demandUrgency === "HIGH" ? "High demand" : s.demandUrgency === "MEDIUM" ? "Medium" : "Low"}</Badge>,
          }))}
        />
      </CardState>
    </ChartCard>
  );
}
