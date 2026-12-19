"use client";

import { useState, useTransition, useOptimistic, useRef } from "react";
import { Loader2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/Toast";
import { RejectionModal } from "@/components/ui/RejectionModal";
import {
  getAdminContent,
  getAdminUsers,
  getAdminStats,
  getAdminAppeals,
  updateContributionStatus,
} from "@/app/actions/admin";
import {
  patchAdminContentCache,
  patchAdminAppealsCache,
} from "@/lib/adminCache";
import { useAdminNav } from "@/hooks/useAdminNav";
import {
  useAdminSectionState,
  DEFAULT_SECTION_STATE,
  type SectionUiState,
} from "@/hooks/useAdminSectionState";
import { ADMIN_SECTIONS } from "@/lib/adminConfig";
import type { ContentView } from "@/lib/adminConfig";
import { AdminStatsCards } from "@/components/admin/AdminStatsCards";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { AdminReportsPanel } from "@/components/admin/AdminReportsPanel";
import { AdminTable } from "@/components/admin/AdminTable";
import { InstitutionDomainAdminPanel } from "@/components/admin/InstitutionDomainAdminPanel";
import { OutreachPanel } from "@/components/admin/OutreachPanel";
import { ShieldUsagePanel } from "@/components/admin/ShieldUsagePanel";
import { SynthUsagePanel } from "@/components/admin/SynthUsagePanel";
import { NetnoKitUsagePanel } from "@/components/admin/NetnoKitUsagePanel";
import {
  buildContentColumns,
  buildUsersColumns,
  buildAppealsColumns,
} from "@/components/admin/columns";
import type { AdminColumnsCtx } from "@/components/admin/columns";
import type {
  AdminAppealItem,
  AdminContentItem,
  AdminPage,
  InstitutionDomainRequestItem,
} from "@/types/admin";
import type { ModerationAction } from "@/types/reports";

type Stats = {
  totalUsers: number;
  totalContent: number;
  sections: Record<string, number>;
};

/** Sub-tabs of the merged Appeals section. */
type AppealsTab = "appeals" | "reports";

const APPEALS_TABS: { id: AppealsTab; label: string }[] = [
  { id: "appeals", label: "Appeals" },
  { id: "reports", label: "Reports" },
];

type AdminDashboardProps = {
  initialStats: Stats;
  initialData?: AdminPage<AdminContentItem>;
  initialInstitutionDomainRequests: AdminPage<InstitutionDomainRequestItem>;
};

// Per-section UI state — switching modules never resets another module's
// view/page/sort/filter, and each module's list stays in the React Query
// cache so returning to it renders instantly with zero DB queries.
// The state shape lives in useAdminSectionState (persisted to localStorage
// so a refresh restores it).

const EMPTY_PAGE: AdminPage<AdminContentItem> = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 10,
  totalPages: 0,
};

export function AdminDashboard({
  initialStats,
  initialData,
  initialInstitutionDomainRequests,
}: AdminDashboardProps) {
  const queryClient = useQueryClient();
  // Navigation persisted in localStorage ("sb_admin_nav") — refreshing /admin
  // restores the last active section instead of resetting to "Feed"
  // (hydration-safe: first render matches SSR defaults, then syncs).
  const { activeSection: activeTab, setActiveSection: setActiveTab } =
    useAdminNav();
  // Per-section UI state persisted in localStorage ("sb_admin_sections") —
  // a refresh reopens every section with its exact view/page/sort/filters,
  // not just the active one (hydration-safe, same pattern as the nav hook).
  const { sectionStates, setSectionState } = useAdminSectionState();
  const [isRejectionModalOpen, setIsRejectionModalOpen] = useState(false);
  // Appeals section is merged with Reports: one section, two tabs. Kept as
  // dashboard state so switching sections and coming back preserves the tab.
  const [appealsTab, setAppealsTab] = useState<AppealsTab>("appeals");
  const tableRef = useRef<HTMLDivElement>(null);
  const [itemToReject, setItemToReject] = useState<{
    contentId: string;
  } | null>(null);

  const [, startTransition] = useTransition();
  const { toast } = useToast();

  const storedUi = sectionStates[activeTab] ?? DEFAULT_SECTION_STATE;
  const isSupervisorsTab = activeTab === "supervisors";
  const isJournalsTab = activeTab === "journals";
  // Sub-views are persisted per section, so a stale value saved for another
  // section (e.g. "recommendations" from Supervisors) must never leak into a
  // section whose toolbar doesn't offer it.
  const view: ContentView =
    (storedUi.view === "recommendations" && !isSupervisorsTab) ||
    (storedUi.view === "journalReviews" && !isJournalsTab)
      ? "posts"
      : storedUi.view;
  const { page, sortBy, statusFilter, entityStatusFilter } = storedUi;
  const isInstitutionDomainsTab = activeTab === "institutionDomains";
  const isInviteTab = activeTab === "invites";
  const isShieldTab = activeTab === "shield";
  const isSynthTab = activeTab === "synth";
  const isNetnoKitTab = activeTab === "netnokit";
  const isAppealsTab = activeTab === "appeals";
  const showReportsPanel = isAppealsTab && appealsTab === "reports";

  const setUi = (patch: Partial<SectionUiState>) =>
    setSectionState(activeTab, patch);

// --- Stats: cached, never refetched on actions (patched optimistically) ---
  const statsQuery = useQuery({
    queryKey: ["admin-stats"],
    queryFn: getAdminStats,
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    initialData: initialStats,
  });
  // --- Appeals list: cached, paginated, newest-first. The cache is keyed by
  // the full filter combination (entityType + admin status + entity status)
  // so swapping filters hits a warm cache when revisited, and the
  // `patchAdminAppealsCache` helper can surgically update the matching row
  // without a refetch after a moderation action (RULE 1).
  const appealsQuery = useQuery({
    queryKey: ["admin-appeals", view, statusFilter, entityStatusFilter],
    queryFn: () =>
      getAdminAppeals(
        undefined,
        undefined,
        view === "posts" ? "POST" : "COMMENT",
      ),
    staleTime: Infinity,
    gcTime: 5 * 60 * 1000,
    enabled: isAppealsTab && !showReportsPanel,
  });
  const appealsData = appealsQuery.data;
  const stats = statsQuery.data;

  // --- Content list: one cached query per (module, view, page, sort, filter).
  // staleTime: Infinity → switching modules back and forth never hits the DB
  // again; lists only change through our own optimistic cache patches.
  const queryKey = [
    "admin-content",
    activeTab,
    view,
    page,
    sortBy,
    statusFilter,
  ] as const;
  const contentQuery = useQuery({
    queryKey,
    queryFn: () =>
      activeTab === "users"
        ? getAdminUsers(page, undefined, statusFilter)
        : getAdminContent(
            activeTab,
            sortBy,
            page,
            undefined,
            view,
            statusFilter,
          ),
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    enabled:
      !isInstitutionDomainsTab &&
      !isInviteTab &&
      !isShieldTab &&
      !isSynthTab &&
      !isNetnoKitTab,
    // SSR-hydrated first page of the default Feed view — zero fetch on mount.
    // Must match the default sort ("reportCount") used by admin/page.tsx.
    initialData:
      activeTab === "feed" &&
      view === "posts" &&
      page === 1 &&
      sortBy === "reportCount" &&
      statusFilter === "all"
        ? initialData
        : undefined,
  });

  const data = contentQuery.data ?? EMPTY_PAGE;

  // RULE 1 micro-interactions: rows toggle instantly via useOptimistic while
  // the mutation syncs the React Query cache in the background.
  const [optimisticItems, applyOptimistic] = useOptimistic(
    data.items,
    (
      state,
      action: {
        id: string;
        patch?: Partial<AdminContentItem>;
        remove?: boolean;
      },
    ) =>
      action.remove
        ? state.filter((it) => it.id !== action.id)
        : state.map((it) =>
            it.id === action.id ? { ...it, ...action.patch } : it,
          ),
  );

  // Appeals tab: optimistic layer for the *moderation state* of the appealed
  // entity (entityStatus: Active/Frozen/Deleted). React Query handles the
  // long-term sync; useOptimistic makes the cell flip instantly the moment
  // the admin clicks Freeze/Unfreeze/Delete/Recover — same pattern as
  // `optimisticItems` above for the content tables.
  const [optimisticAppeals, applyOptimisticAppeal] = useOptimistic<
    AdminAppealItem[],
    { entityId: string; patch: Partial<AdminAppealItem> }
  >(appealsData?.items ?? [], (state, action) =>
    state.map((it) =>
      it.entityId === action.entityId ? { ...it, ...action.patch } : it,
    ),
  );

  // Appeals tab renders the dedicated appeals query — NOT the content list.
  // Two independent status filters are layered on top of the cached rows:
  //   1. statusFilter (admin status): maps onto the appeal lifecycle
  //      PENDING / ACTIONED / DISMISSED (same as before).
  //   2. entityStatusFilter (entity moderation state): independent filter on
  //      the appealed entity's live state — Active / Frozen / Deleted. This
  //      lets admins pivot "show me PENDING appeals against Frozen content"
  //      without any extra DB query (client-side filter on cached data).
  const appealsItems = optimisticAppeals.filter((a) => {
    if (statusFilter === "active") return a.status === "PENDING";
    if (statusFilter === "frozen") return a.status === "ACTIONED";
    if (statusFilter === "deleted") return a.status === "DISMISSED";
    return true; // "all"
  }).filter((a) => {
    if (entityStatusFilter === "active")
      return a.entityStatus === "ACTIVE";
    if (entityStatusFilter === "frozen")
      return a.entityStatus === "FROZEN";
    if (entityStatusFilter === "deleted")
      return a.entityStatus === "DELETED";
    return true; // "all"
  });
  const tableItems: AdminContentItem[] =
    activeTab === "appeals"
      ? appealsItems.map((a) => ({
          ...a,
          isFrozen: a.entityStatus === "FROZEN",
          isDeleted: a.entityStatus === "DELETED",
        })) as unknown as AdminContentItem[]
      : optimisticItems;
// --- Contribution approve/reject: optimistic status flip + cache patch ---
  const contributionMutation = useMutation({
    mutationFn: (vars: {
      id: string;
      status: "APPROVED" | "REJECTED";
      reason?: string;
    }) => updateContributionStatus(vars.id, vars.status, vars.reason),
    onMutate: ({ id, status }) => {
      startTransition(() => applyOptimistic({ id, patch: { status } }));
    },
    onSuccess: (_result, vars) => {
      toast(
        vars.status === "APPROVED"
          ? "Contribution approved"
          : "Contribution rejected",
        "success",
      );
      // Sync cache with the confirmed action (no refetch).
      patchAdminContentCache(queryClient, vars.id, {
        status: vars.status,
      });
    },
    onError: (error) => {
      toast(error.message || "Failed to update contribution", "error");
    },
  });

  // Appeals tab callback: fired by AdminActionsDropdown after every successful
  // moderation action against an appealed entity. Mirrors the new entityState
  // (Active/Frozen/Deleted) onto the appeal row optimistically AND patches
  // the React Query cache so a section switch keeps the change (RULE 1).
  const handleAppealMutated = (
    entityId: string,
    info: {
      action: ModerationAction;
      isFrozen?: boolean;
      isDeleted?: boolean;
    },
  ) => {
    const { isFrozen, isDeleted } = info;
    const nextStatus =
      isDeleted === true
        ? "DELETED"
        : isFrozen === true
          ? "FROZEN"
          : "ACTIVE";
    startTransition(() =>
      applyOptimisticAppeal({
        entityId,
        patch: { entityStatus: nextStatus },
      }),
    );
    patchAdminAppealsCache(queryClient, entityId, {
      entityStatus: nextStatus,
    });
  };

  const handleTabClick = (sectionId: string) => {
    setActiveTab(sectionId); // list state (view/page/filters) is per-section
    // On short screens, the stats grid sits above the table — scroll the
    // user to the table so the just-selected section's data is visible.
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      requestAnimationFrame(() => {
        tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  };

  const handleViewSelect = (nextView: ContentView) => {
    setUi({ view: nextView, page: 1 });
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > data.totalPages || nextPage === page) return;
    setUi({ page: nextPage });
  };

  const handleStatusFilterChange = (
    next: "all" | "active" | "frozen" | "deleted",
  ) => {
    setUi({ statusFilter: next, page: 1 });
  };

  const handleEntityStatusFilterChange = (
    next: "all" | "active" | "frozen" | "deleted",
  ) => {
    setUi({ entityStatusFilter: next, page: 1 });
  };

  const handleSortChange = (next: "createdAt" | "reportCount") => {
    setUi({ sortBy: next, page: 1 });
  };

  const handleApprove = (contentId: string) => {
    contributionMutation.mutate({ id: contentId, status: "APPROVED" });
  };

  const handleReject = (contentId: string) => {
    setItemToReject({ contentId });
    setIsRejectionModalOpen(true);
  };

  const confirmReject = async (reason: string) => {
    if (!itemToReject) return;
    contributionMutation.mutate({
      id: itemToReject.contentId,
      status: "REJECTED",
      reason,
    });
    setIsRejectionModalOpen(false);
    setItemToReject(null);
  };

  const isPending =
    (!isInstitutionDomainsTab &&
      !isInviteTab &&
      !isShieldTab &&
      !isSynthTab &&
      !isNetnoKitTab &&
      contentQuery.isPending) ||
    statsQuery.isPending ||
    contributionMutation.isPending;

  const sectionCount = (sectionId: string) => stats?.sections?.[sectionId] ?? 0;
// Columns are built from the SAME array the table's <thead> and <tbody>
  // render from, so header/cell counts can never drift (see AdminTable).
  const columnsCtx: AdminColumnsCtx = {
    activeTab,
    view,
    isPending,
    onApprove: handleApprove,
    onReject: handleReject,
    onAppealMutated: handleAppealMutated,
  };
  const columns =
    activeTab === "users"
      ? buildUsersColumns(columnsCtx)
      : activeTab === "appeals"
        ? buildAppealsColumns(columnsCtx)
        : buildContentColumns(columnsCtx);

  const emptyMessage = (
    <>
      No content found
      {statusFilter !== "all" && (
        <> with admin status &quot;{statusFilter}&quot;</>
      )}
      {activeTab === "appeals" && entityStatusFilter !== "all" && (
        <>
          {statusFilter !== "all" ? " / " : " with "}
          entity status &quot;{entityStatusFilter}&quot;
        </>
      )}
      . Try a different filter.
    </>
  );

  const activeSectionTitle =
    ADMIN_SECTIONS.find((s) => s.id === activeTab)?.title ?? "";

  return (
    <>
      {stats && (
        <AdminStatsCards
          sections={ADMIN_SECTIONS}
          activeSection={activeTab}
          onSelect={handleTabClick}
          getCount={sectionCount}
        />
      )}

      <div className="flex flex-col lg:flex-row gap-6">
        <AdminSidebar
          sections={ADMIN_SECTIONS}
          activeSection={activeTab}
          onSelect={handleTabClick}
          getCount={sectionCount}
        />

        {/* ⚡ RESPONSIVE: `min-w-0` is required on this flex child — without it,
            a wide table's min-content width forces this column to grow past the
            viewport, so the inner `overflow-x-auto` never scrolls and the last
            (Actions) column gets clipped. */}
        <div className="min-w-0 flex-1">
          {isInstitutionDomainsTab ? (
            <div ref={tableRef} className="scroll-mt-20">
              <InstitutionDomainAdminPanel
                initialData={initialInstitutionDomainRequests}
              />
            </div>
          ) : isInviteTab ? (
            <div ref={tableRef} className="scroll-mt-20">
              <OutreachPanel />
            </div>
          ) : isShieldTab ? (
            <div ref={tableRef} className="scroll-mt-20">
              <ShieldUsagePanel />
            </div>
          ) : isSynthTab ? (
            <div ref={tableRef} className="scroll-mt-20">
              <SynthUsagePanel />
            </div>
          ) : isNetnoKitTab ? (
            <div ref={tableRef} className="scroll-mt-20">
              <NetnoKitUsagePanel />
            </div>
          ) : (
            <div ref={tableRef} className="scroll-mt-20 space-y-4">
              {isAppealsTab && (
                <div
                  role="tablist"
                  aria-label="Appeals and reports"
                  className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
                >
                  {APPEALS_TABS.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={appealsTab === id}
                      onClick={() => setAppealsTab(id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                        appealsTab === id
                          ? "bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-300"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {showReportsPanel ? (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <AdminReportsPanel
                    module="MESSAGES"
                    initialTitle="Group Conversation Reports"
                  />
                </div>
              ) : (
                <div
                  className={`rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden transition-opacity ${isPending ? "opacity-50" : "opacity-100"}`}
                >
                  <AdminToolbar
                    title={`${activeSectionTitle} Management`}
                    subtitle={
                      activeTab !== "users"
                        ? view === "comments"
                          ? "Comments"
                          : view === "recommendations"
                            ? "Recommendations"
                            : view === "journalReviews"
                              ? "Journal Reviews"
                              : "Posts"
                        : undefined
                    }
                    showPostsComments={activeTab !== "users"}
                    showRecommendations={isSupervisorsTab}
                    showJournalReviews={isJournalsTab}
                    view={view}
                    onViewSelect={handleViewSelect}
                    showAppealFilters={isAppealsTab}
                    statusFilter={statusFilter}
                    onStatusFilterChange={handleStatusFilterChange}
                    entityStatusFilter={entityStatusFilter}
                    onEntityStatusFilterChange={handleEntityStatusFilterChange}
                    showStatusFilter={
                      activeTab !== "users" && !isAppealsTab
                    }
                    showSort={activeTab !== "users"}
                    sortBy={sortBy}
                    onToggleSort={() =>
                      handleSortChange(
                        sortBy === "createdAt" ? "reportCount" : "createdAt",
                      )
                    }
                  />

                  {isPending ? (
                    <div className="p-8 text-center">
                      <Loader2 className="inline-block h-8 w-8 animate-spin text-slate-400" />
                    </div>
                  ) : (
                    <AdminTable
                      columns={columns}
                      rows={tableItems}
                      rowKey={(item) => item.id}
                      emptyMessage={emptyMessage}
                    />
                  )}

                  {data.totalPages > 1 && (
                    <AdminPagination
                      page={data.page}
                      total={data.total}
                      totalPages={data.totalPages}
                      itemsCount={data.items.length}
                      isPending={isPending}
                      onPageChange={handlePageChange}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <RejectionModal
        isOpen={isRejectionModalOpen}
        onClose={() => setIsRejectionModalOpen(false)}
        onConfirm={confirmReject}
        title="Confirm Rejection"
        message="Are you sure you want to reject this item? Please provide a reason."
        isConfirming={isPending}
      />
    </>
  );
}
