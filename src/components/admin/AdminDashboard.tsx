import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  CheckCircle2,
  Crown,
  FileAudio,
  FileCheck2,
  FileText,
  History,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  MessageSquareWarning,
  Scale,
  Settings,
  Shield,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { StaffActor, useBackendStore } from '../../hooks/useBackendStore';
import {
  clearCmsSessionToken,
  getCmsSessionToken,
  setCmsSessionToken,
} from '../../lib/authenticatedFetch';
import type { AdminSectionId, StaffRole } from '../../types/backend';
import {
  canAccessSection,
  getDefaultSectionForRole,
  ROLE_LABELS,
} from '../../utils/rbacLogic';
import { AdminBulkImportPanel } from './AdminBulkImportPanel';
import { AdminContentPanel } from './AdminContentPanel';
import { AdminGovernancePanel } from './AdminGovernancePanel';
import { AdminOverviewPanel } from './AdminOverviewPanel';
import { AdminPlansPanel } from './AdminPlansPanel';
import { AdminReviewPanel } from './AdminReviewPanel';
import { AdminSpotlightPanel } from './AdminSpotlightPanel';
import { AdminUsersSecurityPanel } from './AdminUsersSecurityPanel';
import { BooksAndStructuresPanel } from './BooksAndStructuresPanel';
import { CmsAuthGate, type CmsAuthenticatedUser } from './CmsAuthGate';

type BackendStore = ReturnType<typeof useBackendStore>;

interface AdminDashboardProps {
  user: User | null;
  authBusy: boolean;
  onSignInGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
  store: BackendStore;
  onExitToMobileApp: () => void;
}

interface SidebarNavGroup {
  label: string;
  items: {
    id: AdminSectionId;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }[];
}

export function AdminDashboard({
  user,
  store,
  onExitToMobileApp,
}: AdminDashboardProps) {
  const [cmsUser, setCmsUser] = useState<CmsAuthenticatedUser | null>(null);
  const [restoringSession, setRestoringSession] = useState<boolean>(() =>
    Boolean(getCmsSessionToken())
  );
  const [activeSection, setActiveSection] = useState<AdminSectionId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  // If an in-memory CMS session token already exists (e.g. navigating back from Reader App within the same tab), verify it with the server
  useEffect(() => {
    const existingToken = getCmsSessionToken();
    if (!existingToken) {
      setRestoringSession(false);
      return;
    }

    let cancelled = false;
    async function verifyActiveSession() {
      try {
        const res = await fetch('/api/cms/auth/me', { cache: 'no-store' });
        if (!res.ok) {
          clearCmsSessionToken();
          if (!cancelled) setCmsUser(null);
          return;
        }
        const data = (await res.json()) as { user?: CmsAuthenticatedUser };
        if (!cancelled && data.user) {
          setCmsUser(data.user);
          setActiveSection(getDefaultSectionForRole(data.user.role));
          void store.refreshAuthenticatedCmsData();
        } else {
          clearCmsSessionToken();
        }
      } catch {
        clearCmsSessionToken();
        if (!cancelled) setCmsUser(null);
      } finally {
        if (!cancelled) setRestoringSession(false);
      }
    }

    void verifyActiveSession();
    return () => {
      cancelled = true;
    };
  }, [store.refreshAuthenticatedCmsData]);

  const handleCmsAuthenticated = useCallback(
    (authenticatedUser: CmsAuthenticatedUser, token: string) => {
      setCmsSessionToken(token);
      setCmsUser(authenticatedUser);
      setActiveSection(getDefaultSectionForRole(authenticatedUser.role));
      void store.refreshAuthenticatedCmsData();
    },
    [store.refreshAuthenticatedCmsData]
  );

  const handleCmsLogout = useCallback(async () => {
    try {
      await fetch('/api/cms/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless of network outcome
    } finally {
      clearCmsSessionToken();
      setCmsUser(null);
      setNotificationsOpen(false);
      setMobileMenuOpen(false);
    }
  }, []);

  const activeRole: StaffRole = cmsUser?.role ?? 'editor';

  // Enforce strict role-section alignment whenever activeRole or activeSection changes
  useEffect(() => {
    if (!cmsUser) return;
    if (!canAccessSection(cmsUser.role, activeSection)) {
      setActiveSection(getDefaultSectionForRole(cmsUser.role));
    }
  }, [cmsUser, activeSection]);

  const actor: StaffActor = useMemo(
    () => ({
      uid: cmsUser?.id ?? 'unauthenticated',
      email: cmsUser?.email || cmsUser?.username || 'cms-staff',
      role: activeRole,
    }),
    [cmsUser?.id, cmsUser?.email, cmsUser?.username, activeRole]
  );

  // Brief verification splash while checking an already-in-memory token
  if (restoringSession) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#F8FAFC] text-[#0F172A]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-[#2563EB]" />
          <p className="text-xs font-semibold text-slate-500">Verifying CMS session…</p>
        </div>
      </div>
    );
  }

  // STRICT AUTHENTICATION GATE: Zero CMS navigation, features, or data are rendered prior to login
  if (!cmsUser) {
    return (
      <CmsAuthGate
        onAuthenticated={handleCmsAuthenticated}
        onExitToMobileApp={onExitToMobileApp}
      />
    );
  }

  const pendingReviewsCount = store.cmsBooks.filter((b) => b.status === 'pending_review').length;
  const pendingPlanReviewsCount = store.cmsPlans.filter((p) => p.status === 'in_review').length;
  const openTicketsCount = store.supportTickets.filter((t) => t.status !== 'resolved').length;

  const navGroups: SidebarNavGroup[] = [
    {
      label: 'Dashboard',
      items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }],
    },
    {
      label: 'Content',
      items: [
        {
          id: 'daily-spotlight',
          label: 'Daily Spotlight',
          icon: Sparkles,
          badge: store.unreadCmsNotificationCount,
        },
        {
          id: 'plans-cms',
          label: 'Plans & Categories',
          icon: Layers,
          badge: pendingPlanReviewsCount,
        },
        { id: 'books', label: 'Books & Structures', icon: BookOpen },
        { id: 'verses', label: 'Verses & Meaning', icon: FileText },
        { id: 'audio', label: 'Audio Library', icon: FileAudio },
        { id: 'bulk-import', label: 'Bulk Imports', icon: Upload },
        {
          id: 'review-queue',
          label: 'Review & Publish',
          icon: CheckCircle2,
          badge: pendingReviewsCount,
        },
      ],
    },
    {
      label: 'Users & Operations',
      items: [
        { id: 'users-roles', label: 'Users & Roles', icon: Users },
        {
          id: 'security-support',
          label: 'Security & Support',
          icon: LifeBuoy,
          badge: openTicketsCount,
        },
        { id: 'community-mod', label: 'Community Moderation', icon: MessageSquareWarning },
      ],
    },
    {
      label: 'Governance',
      items: [
        { id: 'edit-log', label: 'Edit Log', icon: History },
        { id: 'sources-rights', label: 'Sources & Rights', icon: FileCheck2 },
        { id: 'settings', label: 'Settings', icon: Settings },
      ],
    },
  ];

  const activeSectionLabel =
    navGroups.flatMap((g) => g.items).find((i) => i.id === activeSection)?.label ?? 'Overview';

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-white">
      {/* Brand Lockup */}
      <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F172A] text-white">
            <Scale className="h-4 w-4 text-amber-400" />
          </div>
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-bold text-slate-950">
              Constitution &amp; Law
            </p>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-blue-600">
              Backend CMS
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close sidebar"
          className="text-slate-500 hover:text-slate-900 lg:hidden cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Grouped RBAC-Filtered Navigation */}
      <nav aria-label="Backend dashboard navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => {
          const visibleItems = group.items.filter((item) => canAccessSection(activeRole, item.id));
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.label}>
              <p className="px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                {group.label}
              </p>
              <div className="mt-1.5 space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveSection(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex h-10 w-full items-center justify-between rounded-lg px-3 text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-blue-50 text-[#2563EB]'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.badge === 'number' && item.badge > 0 && (
                        <span className="rounded-md bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-white">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom Return to Mobile App CTA */}
      <div className="border-t border-slate-200 p-3">
        <button
          type="button"
          onClick={onExitToMobileApp}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Mobile App
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full bg-[#F8FAFC] text-[#0F172A]">
      {/* Fixed 260px Desktop Left Sidebar */}
      <aside className="hidden w-[260px] shrink-0 border-r border-slate-200 lg:block">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[260px] max-w-[82vw] border-r border-slate-200 shadow-2xl">
            {renderSidebarContent()}
          </div>
          <div
            className="flex-1 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Fluid Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 1-Row Sticky Top Breadcrumb & Authenticated Staff Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-md lg:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <span className="hidden font-medium text-slate-400 sm:inline">Backend CMS</span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="truncate font-display text-sm font-bold text-slate-950">
                {activeSectionLabel}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {/* CMS Midnight / Morning Daily Spotlight Notifications */}
            {canAccessSection(activeRole, 'daily-spotlight') && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((prev) => !prev)}
                  aria-label="Open CMS reminder notifications"
                  className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {store.unreadCmsNotificationCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-md bg-blue-600 px-1 font-mono text-[9px] font-bold tabular-nums text-white">
                      {store.unreadCmsNotificationCount}
                    </span>
                  )}
                </button>

                {notificationsOpen && (
                  <div className="absolute right-0 z-50 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="text-xs font-bold text-slate-950">
                        CMS Daily Reminders
                      </span>
                      <button
                        type="button"
                        onClick={() => void store.markAllCmsNotificationsRead()}
                        className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    </div>
                    <div className="mt-2 max-h-72 space-y-2 overflow-y-auto">
                      {store.cmsNotifications.length === 0 ? (
                        <p className="py-4 text-center text-xs text-slate-500">
                          No scheduled reminders yet.
                        </p>
                      ) : (
                        store.cmsNotifications.slice(0, 8).map((notif) => (
                          <button
                            key={notif.id}
                            type="button"
                            onClick={() => {
                              void store.markCmsNotificationRead(notif.id);
                              setActiveSection('daily-spotlight');
                              setNotificationsOpen(false);
                            }}
                            className={`w-full rounded-lg border p-2.5 text-left transition cursor-pointer ${
                              notif.isRead
                                ? 'border-slate-100 bg-white hover:bg-slate-50'
                                : 'border-blue-200 bg-blue-50/70 hover:bg-blue-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] font-bold text-blue-700 tabular-nums">
                                {notif.scheduledSlot} · {notif.triggerDate}
                              </span>
                              {!notif.isRead && (
                                <span className="text-[10px] font-bold text-blue-600">New</span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs font-bold text-slate-950">{notif.title}</p>
                            <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">
                              {notif.message}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Verified Staff Role Badge */}
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
              {cmsUser.isSuperAdmin ? (
                <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              ) : (
                <Shield className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
              )}
              <div className="hidden text-left leading-tight sm:block">
                <p className="max-w-[140px] truncate text-xs font-bold text-slate-900">
                  {cmsUser.displayName}
                </p>
                <p className="font-mono text-[10px] font-semibold text-slate-500">
                  @{cmsUser.username} ·{' '}
                  {cmsUser.isSuperAdmin ? 'Super Admin' : ROLE_LABELS[activeRole]}
                </p>
              </div>
              <span className="text-[11px] font-bold text-slate-900 sm:hidden">
                {cmsUser.isSuperAdmin ? 'Super Admin' : ROLE_LABELS[activeRole]}
              </span>
            </div>

            {/* Sign Out Button */}
            <button
              type="button"
              onClick={() => void handleCmsLogout()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {/* Main Content Canvas */}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-7">
          {activeSection === 'overview' && (
            <AdminOverviewPanel
              activeRole={activeRole}
              cmsBooks={store.cmsBooks}
              audioTracks={store.audioTracks}
              staffRoles={store.staffRoles}
              userDirectory={store.userDirectory}
              supportTickets={store.supportTickets}
              communityPosts={store.communityPosts}
              auditLogs={store.auditLogs}
              onNavigate={setActiveSection}
            />
          )}

          {activeSection === 'daily-spotlight' && (
            <AdminSpotlightPanel
              activeRole={activeRole}
              actor={actor}
              cmsBooks={store.cmsBooks}
              spotlights={store.spotlights}
              todaySpotlight={store.todaySpotlight}
              cmsNotifications={store.cmsNotifications}
              onSaveSpotlight={store.saveSpotlight}
              onDeleteSpotlight={store.deleteSpotlight}
              onUploadMedia={store.uploadSpotlightMedia}
              onTriggerReminder={store.triggerDailySpotlightReminder}
            />
          )}

          {activeSection === 'plans-cms' && (
            <AdminPlansPanel
              activeRole={activeRole}
              actor={actor}
              cmsBooks={store.cmsBooks}
              categories={store.planCategories}
              plans={store.cmsPlans}
              onSaveCategory={store.savePlanCategory}
              onReorderCategories={store.reorderPlanCategories}
              onDeleteCategory={store.deletePlanCategory}
              onSavePlan={store.saveStudyPlan}
              onReviewPlan={store.reviewStudyPlan}
              onDeletePlan={store.deleteStudyPlan}
              onUploadMedia={store.uploadPlanMedia}
            />
          )}

          {activeSection === 'books' && (
            <BooksAndStructuresPanel
              activeRole={activeRole}
              actor={actor}
              isFirebaseSignedIn={Boolean(user)}
              contentAudioMetadata={store.contentAudioMetadata}
              onUpsertContentAudio={store.upsertContentAudioMetadata}
            />
          )}

          {(activeSection === 'verses' || activeSection === 'audio') && (
            <AdminContentPanel
              mode={activeSection}
              activeRole={activeRole}
              actor={actor}
              isFirebaseSignedIn={Boolean(user)}
              cmsBooks={store.cmsBooks}
              audioTracks={store.audioTracks}
              contentAudioMetadata={store.contentAudioMetadata}
              onUpsertBook={store.upsertCmsBook}
              onReviewBook={store.reviewCmsBook}
              onDeleteBook={store.deleteCmsBook}
              onAddChapter={store.addChapterToBook}
              onUpsertClause={store.upsertClauseInBook}
              onDeleteClause={store.deleteClauseInBook}
              onUpsertContentAudio={store.upsertContentAudioMetadata}
              onDeleteContentAudio={store.deleteContentAudioMetadata}
              onUpdateContentAudioStatus={store.updateContentAudioStatus}
              onUpsertAudioTrack={store.upsertAudioTrack}
              onUpdateAudioStatus={store.updateAudioTrackStatus}
            />
          )}

          {activeSection === 'bulk-import' && (
            <AdminBulkImportPanel
              activeRole={activeRole}
              actor={actor}
              settings={store.systemSettings}
              onImportBooks={store.bulkImportBooks}
            />
          )}

          {activeSection === 'review-queue' && (
            <AdminReviewPanel
              activeRole={activeRole}
              actor={actor}
              cmsBooks={store.cmsBooks}
              onReviewBook={store.reviewCmsBook}
            />
          )}

          {(activeSection === 'users-roles' ||
            activeSection === 'security-support' ||
            activeSection === 'community-mod') && (
            <AdminUsersSecurityPanel
              mode={activeSection}
              activeRole={activeRole}
              actor={actor}
              currentCmsUser={cmsUser}
              userDirectory={store.userDirectory}
              supportTickets={store.supportTickets}
              communityPosts={store.communityPosts}
              onAssignRole={store.assignUserRole}
              onUpdateUserStatus={store.updateUserAccountStatus}
              onUpdateTicket={store.updateSupportTicket}
              onModeratePost={store.moderateCommunityPost}
            />
          )}

          {(activeSection === 'edit-log' ||
            activeSection === 'sources-rights' ||
            activeSection === 'settings') && (
            <AdminGovernancePanel
              mode={activeSection}
              activeRole={activeRole}
              actor={actor}
              cmsBooks={store.cmsBooks}
              auditLogs={store.auditLogs}
              sourcesRights={store.sourcesRights}
              systemSettings={store.systemSettings}
              onUpsertSourceRight={store.upsertSourceRight}
              onUpdateSettings={store.updateSystemSettings}
            />
          )}
        </main>
      </div>
    </div>
  );
}
