"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Download, Loader2, Search } from "lucide-react";
import {
  getAdminNetnoKitSummary,
  getAdminNetnoKitUsage,
} from "@/app/actions/admin";
import { AdminTable, type AdminColumn } from "@/components/admin/AdminTable";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { UsageSummaryCard } from "@/components/admin/UsageSummaryCard";
import { Button } from "@/components/ui/button";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import type {
  AdminNetnoKitKind,
  AdminNetnoKitUsageItem,
} from "@/types/admin";

const KIND_TABS: {
  id: AdminNetnoKitKind;
  label: string;
  Icon: typeof Search;
}[] = [
  { id: "COLLECT", label: "Collect", Icon: Search },
  { id: "EXPORT", label: "Export", Icon: Download },
];

function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const COLUMNS: AdminColumn<AdminNetnoKitUsageItem>[] = [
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
    key: "platform",
    header: "Platform",
    render: (item) => (
      <span className="text-xs capitalize text-slate-700 dark:text-slate-300">
        {item.platform ?? "—"}
      </span>
    ),
    cellClassName: "w-28",
  },
  {
    key: "provider",
    header: "Provider",
    render: (item) => (
      <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
        {item.provider ?? "—"}
      </span>
    ),
    cellClassName: "w-40",
  },
  {
    key: "commentCount",
    header: "Comments",
    render: (item) => (
      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
        {item.commentCount}
      </span>
    ),
    cellClassName: "w-24",
  },
  {
    key: "createdAt",
    header: "Used",
    render: (item) => (
      <span className="text-xs text-slate-500 dark:text-slate-400">
        {formatDate(item.createdAt)}
      </span>
    ),
    cellClassName: "w-32",
  },
];

/** Admin → NetnoKit: collection and export runs, newest first. */
export function NetnoKitUsagePanel() {
  const [kind, setKind] = useState<AdminNetnoKitKind>("COLLECT");
  const [page, setPage] = useState(1);

  const summaryQuery = useQuery({
    queryKey: ["admin-netnokit-summary"],
    queryFn: () => getAdminNetnoKitSummary(),
    staleTime: Infinity,
    gcTime: 5 * 60 * 1000,
  });

  const usageQuery = useQuery({
    queryKey: ["admin-netnokit-usage", kind, page],
    queryFn: () => getAdminNetnoKitUsage(kind, page, ADMIN_PAGE_SIZE),
    staleTime: Infinity,
    gcTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const summary = summaryQuery.data;
  const data = usageQuery.data;
  const items = data?.items ?? [];

  const handleKindChange = (nextKind: AdminNetnoKitKind) => {
    if (nextKind === kind) return;
    setKind(nextKind);
    setPage(1);
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage === page) return;
    if (data && nextPage > data.totalPages) return;
    setPage(nextPage);
  };

  const tabClass = (active: AdminNetnoKitKind, id: AdminNetnoKitKind) =>
    active === id
      ? "bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-300"
      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100";

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800/50 sm:max-w-90">
        <div className="flex">
          {KIND_TABS.map(({ id, label, Icon }) => {
            const count = summary?.[id === "COLLECT" ? "collect" : "export"].total;
            return (
              <Button
                key={id}
                type="button"
                size="sm"
                onClick={() => handleKindChange(id)}
                className={`flex-1 rounded-none border-none bg-transparent px-3 py-2 text-xs font-semibold transition ${tabClass(kind, id)}`}
              >
                <Icon className="mr-1.5 h-3.5 w-3.5" />
                {label}
                {typeof count === "number" && (
                  <span className="ml-1.5 rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                    {count}
                  </span>
                )}
              </Button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <UsageSummaryCard
          label="Collections"
          value={summary?.collect.total}
          caption={`${summary?.collect.last7Days ?? 0} in the last 7 days`}
        />
        <UsageSummaryCard
          label="Exports"
          value={summary?.export.total}
          caption={`${summary?.export.last7Days ?? 0} in the last 7 days`}
        />
        <UsageSummaryCard
          label="Total runs"
          value={summary?.total}
          caption={
            summary
              ? `${summary.collect.last7Days + summary.export.last7Days} in the last 7 days`
              : "0 in the last 7 days"
          }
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
            emptyMessage={
              kind === "COLLECT"
                ? "No NetnoKit collections recorded yet."
                : "No NetnoKit exports recorded yet."
            }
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
