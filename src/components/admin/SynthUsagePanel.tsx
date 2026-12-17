"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  getAdminSynthSummary,
  getAdminSynthUsage,
} from "@/app/actions/admin";
import { AdminTable, type AdminColumn } from "@/components/admin/AdminTable";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { UsageSummaryCard } from "@/components/admin/UsageSummaryCard";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import type { AdminSynthUsageItem } from "@/types/admin";

function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const COLUMNS: AdminColumn<AdminSynthUsageItem>[] = [
  {
    key: "scholar",
    header: "Scholar",
    render: (item) => (
      <div>
        <div className="font-medium text-slate-900 dark:text-slate-100">
          {item.user?.name ?? item.user?.email ?? "Unknown scholar"}
        </div>
        {item.user?.handle && (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            @{item.user.handle}
          </div>
        )}
      </div>
    ),
  },
  {
    key: "dateKey",
    header: "Day (UTC)",
    render: (item) => (
      <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
        {item.dateKey}
      </span>
    ),
    cellClassName: "w-32",
  },
  {
    key: "extractions",
    header: "Extractions",
    render: (item) => (
      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
        {item.extractionsCount}
      </span>
    ),
    cellClassName: "w-28",
  },
  {
    key: "syntheses",
    header: "Syntheses",
    render: (item) => (
      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
        {item.synthesesCount}
      </span>
    ),
    cellClassName: "w-28",
  },
  {
    key: "updatedAt",
    header: "Updated",
    render: (item) => (
      <span className="text-xs text-slate-500 dark:text-slate-400">
        {formatDate(item.updatedAt)}
      </span>
    ),
    cellClassName: "w-32",
  },
];

/** Admin → Scholar Synth: shared-key usage per scholar per UTC day. */
export function SynthUsagePanel() {
  const [page, setPage] = useState(1);

  const summaryQuery = useQuery({
    queryKey: ["admin-synth-summary"],
    queryFn: () => getAdminSynthSummary(),
    staleTime: Infinity,
    gcTime: 5 * 60 * 1000,
  });

  const usageQuery = useQuery({
    queryKey: ["admin-synth-usage", page],
    queryFn: () => getAdminSynthUsage(page, ADMIN_PAGE_SIZE),
    staleTime: Infinity,
    gcTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const summary = summaryQuery.data;
  const data = usageQuery.data;
  const items = data?.items ?? [];

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage === page) return;
    if (data && nextPage > data.totalPages) return;
    setPage(nextPage);
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <UsageSummaryCard
          label="Extractions · 7d"
          value={summary?.last7Days.extractions}
          caption={`${summary?.today.extractions ?? 0} today`}
        />
        <UsageSummaryCard
          label="Syntheses · 7d"
          value={summary?.last7Days.syntheses}
          caption={`${summary?.today.syntheses ?? 0} today`}
        />
        <UsageSummaryCard
          label="Active scholars · 7d"
          value={summary?.last7Days.scholars}
          caption={`${summary?.today.scholars ?? 0} today`}
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {usageQuery.isPending ? (
          <div className="p-8 text-center">
            <Loader2 className="inline-block h-8 w-8 animate-spin text-slate-400" />
          </div>
        ) : (
          <AdminTable
            columns={COLUMNS}
            rows={items}
            rowKey={(item) => item.id}
            emptyMessage="No Scholar Synth usage recorded yet."
          />
        )}
        {data && data.totalPages > 1 && (
          <AdminPagination
            page={data.page}
            total={data.total}
            totalPages={data.totalPages}
            itemsCount={items.length}
            isPending={usageQuery.isFetching}
            onPageChange={handlePageChange}
          />
        )}
      </div>
    </div>
  );
}
