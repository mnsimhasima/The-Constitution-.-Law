import { useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ChevronRight,
  Compass,
  Play,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  PlanCategoryRecord,
  PlanStudyMode,
  StudyPlanRecord,
  UserPlanProgressRecord,
  UserPlanSubscriptionRecord,
} from '../types/backend';
import type { LanguageCode, LawBook } from '../types/library';
import { PlanDetailSheet } from './plans/PlanDetailSheet';
import { PlanFindTab } from './plans/PlanFindTab';
import { PlanOverviewScreen } from './plans/PlanOverviewScreen';
import { PlanReaderFlowModal } from './plans/PlanReaderFlowModal';
import {
  buildPlanSearchHaystack,
  getPlanCategoryNames,
  getPlanProgressSummary,
} from './plans/planUiUtils';

export type PlansHubTab = 'my_plans' | 'find_plans' | 'saved' | 'completed';

interface PlansViewProps {
  books: LawBook[];
  language: LanguageCode;
  searchQuery: string;
  onSearchQueryChange?: (q: string) => void;
  onClearSearch: () => void;
  // CMS-driven Plans & Categories
  planCategories: PlanCategoryRecord[];
  plans: StudyPlanRecord[];
  subscriptions: UserPlanSubscriptionRecord[];
  progressList: UserPlanProgressRecord[];
  onSubscribePlan: (params: {
    planId: string;
    studyMode: PlanStudyMode;
    visibleToFriends: boolean;
  }) => Promise<UserPlanSubscriptionRecord>;
  onToggleSaveStudyPlan: (planId: string, isSaved: boolean) => Promise<void>;
  onSetPlanItemCompleted: (params: {
    planId: string;
    planDayId: string;
    planDayItemId: string;
    isCompleted: boolean;
  }) => Promise<void>;
  onCompleteStudyPlan: (params: {
    planId: string;
    rating?: number;
    reviewText?: string;
  }) => Promise<void>;
  // Legacy library sync hooks (keeps Profile activity & Reading Progress unified)
  startedPlanIds: string[];
  savedPlanIds: string[];
  completedPlanDayIds: string[];
  onStartPlan: (planId: string) => void;
  onToggleSavedPlan: (planId: string, planTitle?: string) => void;
  onTogglePlanDayComplete: (planId: string, dayId: string) => void;
  onOpenReader: (bookId: string, chapterId: string, clauseId?: string) => void;
  onPlayChapterAudio: (bookId: string, chapterId: string, startClauseIndex?: number) => void;
}

export function PlansView({
  books,
  searchQuery,
  planCategories,
  plans,
  subscriptions,
  progressList,
  onSubscribePlan,
  onToggleSaveStudyPlan,
  onSetPlanItemCompleted,
  onCompleteStudyPlan,
  startedPlanIds,
  savedPlanIds,
  onStartPlan,
  onToggleSavedPlan,
  onTogglePlanDayComplete,
  onOpenReader,
  onPlayChapterAudio,
}: PlansViewProps) {
  const [activeHubTab, setActiveHubTab] = useState<PlansHubTab>('find_plans');
  const [selectedDetailPlanId, setSelectedDetailPlanId] = useState<string | null>(null);
  const [activeOverviewPlanId, setActiveOverviewPlanId] = useState<string | null>(null);
  const [readerFlow, setReaderFlow] = useState<{
    planId: string;
    dayNumber: number;
    itemIndex: number;
    isSampleMode: boolean;
  } | null>(null);

  const subByPlanId = useMemo(
    () => new Map(subscriptions.map((s) => [s.planId, s])),
    [subscriptions]
  );

  // Filter across title, category, sub-category, article, law section, Ambedkar book, or case law
  const searchMatchedPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return plans;
    return plans.filter((plan) =>
      buildPlanSearchHaystack(plan, planCategories).includes(q)
    );
  }, [plans, planCategories, searchQuery]);

  const myActivePlans = useMemo(
    () =>
      searchMatchedPlans.filter((plan) => {
        const sub = subByPlanId.get(plan.id);
        if (sub) return sub.status === 'active';
        return startedPlanIds.includes(plan.id);
      }),
    [searchMatchedPlans, subByPlanId, startedPlanIds]
  );

  const savedPlans = useMemo(
    () =>
      searchMatchedPlans.filter((plan) => {
        const sub = subByPlanId.get(plan.id);
        return Boolean(sub?.isSaved) || savedPlanIds.includes(plan.id);
      }),
    [searchMatchedPlans, subByPlanId, savedPlanIds]
  );

  const completedPlans = useMemo(
    () =>
      searchMatchedPlans.filter((plan) => {
        const sub = subByPlanId.get(plan.id);
        return sub?.status === 'completed';
      }),
    [searchMatchedPlans, subByPlanId]
  );

  const selectedDetailPlan = useMemo(
    () => plans.find((p) => p.id === selectedDetailPlanId) ?? null,
    [plans, selectedDetailPlanId]
  );

  const activeOverviewPlan = useMemo(
    () => plans.find((p) => p.id === activeOverviewPlanId) ?? null,
    [plans, activeOverviewPlanId]
  );

  const flowPlan = useMemo(
    () => (readerFlow ? plans.find((p) => p.id === readerFlow.planId) ?? null : null),
    [plans, readerFlow]
  );

  const isPlanSaved = (planId: string) =>
    Boolean(subByPlanId.get(planId)?.isSaved) || savedPlanIds.includes(planId);

  const isPlanSubscribed = (planId: string) =>
    Boolean(subByPlanId.get(planId)) || startedPlanIds.includes(planId);

  const handleToggleSave = async (plan: StudyPlanRecord) => {
    const nextSaved = !isPlanSaved(plan.id);
    await onToggleSaveStudyPlan(plan.id, nextSaved);
    if (savedPlanIds.includes(plan.id) !== nextSaved) {
      onToggleSavedPlan(plan.id, plan.title);
    }
  };

  const handleStartPlanConfirm = async (
    plan: StudyPlanRecord,
    studyMode: PlanStudyMode,
    visibleToFriends: boolean
  ) => {
    await onSubscribePlan({ planId: plan.id, studyMode, visibleToFriends });
    onStartPlan(plan.id);
    setSelectedDetailPlanId(null);
    setActiveOverviewPlanId(plan.id);
    setActiveHubTab('my_plans');
  };

  const handleToggleItemComplete = async (
    plan: StudyPlanRecord,
    dayId: string,
    itemId: string,
    nextDone: boolean
  ) => {
    await onSetPlanItemCompleted({
      planId: plan.id,
      planDayId: dayId,
      planDayItemId: itemId,
      isCompleted: nextDone,
    });
    const day = plan.days.find((d) => d.id === dayId);
    if (day && nextDone) {
      const updatedProgress = [
        ...progressList.filter((p) => !(p.planDayId === dayId && p.planDayItemId === itemId)),
        {
          id: `local-${dayId}-${itemId}`,
          userId: 'current',
          planId: plan.id,
          planDayId: dayId,
          planDayItemId: itemId,
          isCompleted: true,
          completedAt: new Date().toISOString(),
        },
      ];
      const allDayDone = day.items
        .filter((it) => !it.isDeleted)
        .every((it) =>
          updatedProgress.some(
            (p) => p.planDayId === dayId && p.planDayItemId === it.id && p.isCompleted
          )
        );
      if (allDayDone) {
        onTogglePlanDayComplete(plan.id, dayId);
      }
    }
  };

  // Screen 3: Active Plan Overview Screen
  if (activeOverviewPlan) {
    return (
      <>
        <PlanOverviewScreen
          plan={activeOverviewPlan}
          subscription={subByPlanId.get(activeOverviewPlan.id)}
          progressList={progressList.filter((p) => p.planId === activeOverviewPlan.id)}
          isSaved={isPlanSaved(activeOverviewPlan.id)}
          onBack={() => setActiveOverviewPlanId(null)}
          onToggleSave={() => void handleToggleSave(activeOverviewPlan)}
          onToggleItemComplete={(dayId, itemId, nextDone) =>
            handleToggleItemComplete(activeOverviewPlan, dayId, itemId, nextDone)
          }
          onOpenSequentialItem={(dayNumber, itemIndex) =>
            setReaderFlow({
              planId: activeOverviewPlan.id,
              dayNumber,
              itemIndex,
              isSampleMode: false,
            })
          }
        />

        {flowPlan && readerFlow && (
          <PlanReaderFlowModal
            plan={flowPlan}
            dayNumber={readerFlow.dayNumber}
            initialItemIndex={readerFlow.itemIndex}
            isSampleMode={readerFlow.isSampleMode}
            books={books}
            progressList={progressList.filter((p) => p.planId === flowPlan.id)}
            onClose={() => setReaderFlow(null)}
            onMarkItemComplete={(dayId, itemId, nextDone) =>
              handleToggleItemComplete(flowPlan, dayId, itemId, nextDone)
            }
            onSelectNextDay={(nextDayNumber) =>
              setReaderFlow((prev) =>
                prev ? { ...prev, dayNumber: nextDayNumber, itemIndex: 0 } : null
              )
            }
            onCompletePlan={(rating) =>
              onCompleteStudyPlan({ planId: flowPlan.id, rating })
            }
            onOpenReader={onOpenReader}
            onPlayChapterAudio={onPlayChapterAudio}
          />
        )}
      </>
    );
  }

  // Screen 2: Plan Detail & Start Flow
  if (selectedDetailPlan) {
    return (
      <>
        <PlanDetailSheet
          plan={selectedDetailPlan}
          categories={planCategories}
          subscription={subByPlanId.get(selectedDetailPlan.id)}
          isSubscribed={isPlanSubscribed(selectedDetailPlan.id)}
          isSaved={isPlanSaved(selectedDetailPlan.id)}
          onBack={() => setSelectedDetailPlanId(null)}
          onOpenOverview={() => {
            const id = selectedDetailPlan.id;
            setSelectedDetailPlanId(null);
            setActiveOverviewPlanId(id);
          }}
          onToggleSave={() => void handleToggleSave(selectedDetailPlan)}
          onSampleDayOne={() =>
            setReaderFlow({
              planId: selectedDetailPlan.id,
              dayNumber: selectedDetailPlan.days[0]?.dayNumber ?? 1,
              itemIndex: 0,
              isSampleMode: true,
            })
          }
          onStartPlan={(mode, visible) =>
            handleStartPlanConfirm(selectedDetailPlan, mode, visible)
          }
        />

        {flowPlan && readerFlow && (
          <PlanReaderFlowModal
            plan={flowPlan}
            dayNumber={readerFlow.dayNumber}
            initialItemIndex={readerFlow.itemIndex}
            isSampleMode={readerFlow.isSampleMode}
            books={books}
            progressList={progressList.filter((p) => p.planId === flowPlan.id)}
            onClose={() => setReaderFlow(null)}
            onMarkItemComplete={(dayId, itemId, nextDone) =>
              handleToggleItemComplete(flowPlan, dayId, itemId, nextDone)
            }
            onSelectNextDay={(nextDayNumber) =>
              setReaderFlow((prev) =>
                prev ? { ...prev, dayNumber: nextDayNumber, itemIndex: 0 } : null
              )
            }
            onCompletePlan={(rating) =>
              onCompleteStudyPlan({ planId: flowPlan.id, rating })
            }
            onOpenReader={onOpenReader}
            onPlayChapterAudio={onPlayChapterAudio}
          />
        )}
      </>
    );
  }

  const HUB_TABS: Array<{ id: PlansHubTab; label: string; count?: number }> = [
    { id: 'my_plans', label: 'My Plans', count: myActivePlans.length },
    { id: 'find_plans', label: 'Find Plans' },
    { id: 'saved', label: 'Saved', count: savedPlans.length },
    { id: 'completed', label: 'Completed', count: completedPlans.length },
  ];

  // Screen 1: Main "Plans" Hub
  return (
    <div className="min-w-0 space-y-5">
      {/* Header: "Plans" title (search is handled by the single top navigation search bar) */}
      <div>
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-blue-600 dark:text-blue-400">
          Structured Legal Learning
        </p>
        <h1 className="mt-0.5 font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
          Plans
        </h1>
      </div>

      {/* Top Segmented Tabs: My Plans | Find Plans | Saved | Completed */}
      <div
        role="tablist"
        aria-label="Plans sections"
        className="flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-slate-200/90 bg-white p-1.5 dark:border-slate-800 dark:bg-[#121620] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {HUB_TABS.map((tab) => {
          const active = activeHubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveHubTab(tab.id)}
              className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition cursor-pointer ${
                active
                  ? 'bg-[#2563EB] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    active ? 'text-blue-100' : 'text-slate-400'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeHubTab === 'find_plans' && (
        <PlanFindTab
          categories={planCategories}
          plans={searchMatchedPlans}
          searchQuery={searchQuery}
          onSelectPlan={(plan) => setSelectedDetailPlanId(plan.id)}
        />
      )}

      {activeHubTab === 'my_plans' && (
        <section aria-label="My active study plans" className="space-y-3.5">
          {myActivePlans.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-[#121620]">
              <Compass className="mx-auto h-8 w-8 text-[#2563EB] dark:text-blue-400" />
              <h2 className="mt-3 font-display text-lg font-bold text-slate-950 dark:text-white">
                No active plans yet
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Start a daily Constitution, Law, Ambedkar Book, or Case Law study plan to track your progress.
              </p>
              <button
                type="button"
                onClick={() => setActiveHubTab('find_plans')}
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#2563EB] px-5 text-xs font-bold text-white shadow-md hover:bg-[#1D4ED8] cursor-pointer"
              >
                Find a Plan
              </button>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {myActivePlans.map((plan) => {
                const stats = getPlanProgressSummary(
                  plan,
                  progressList.filter((p) => p.planId === plan.id)
                );
                const sub = subByPlanId.get(plan.id);
                const { parents } = getPlanCategoryNames(plan, planCategories);
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setActiveOverviewPlanId(plan.id)}
                    className="flex flex-col justify-between overflow-hidden rounded-[22px] border border-slate-200/90 bg-white p-4 text-left shadow-sm transition hover:border-blue-500 dark:border-slate-800 dark:bg-[#121620] cursor-pointer"
                  >
                    <div className="flex items-start gap-3.5">
                      <div className="h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-900">
                        {plan.coverImageUrl ? (
                          <img
                            src={plan.coverImageUrl}
                            alt={plan.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="h-full w-full bg-gradient-to-br from-[#0F1E4A] to-[#2563EB]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-blue-600 dark:text-blue-400">
                          {parents[0]?.name ?? 'Study Plan'}
                          {sub?.studyMode === 'group' ? ' · Study Group' : ''}
                        </p>
                        <h3 className="mt-0.5 line-clamp-2 font-display text-base font-bold leading-snug text-slate-950 dark:text-white">
                          {plan.title}
                        </h3>
                        <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {stats.completedDays} of {plan.durationDays} days · {stats.percentage}%
                        </p>
                      </div>

                      <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
                    </div>

                    <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-[#2563EB] transition-all"
                        style={{ width: `${Math.max(4, stats.percentage)}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeHubTab === 'saved' && (
        <section aria-label="Saved study plans" className="space-y-3.5">
          {savedPlans.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-[#121620]">
              <Bookmark className="mx-auto h-8 w-8 text-amber-500" />
              <h2 className="mt-3 font-display text-lg font-bold text-slate-950 dark:text-white">
                No saved plans yet
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Bookmark any reading or video plan for later study.
              </p>
              <button
                type="button"
                onClick={() => setActiveHubTab('find_plans')}
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#2563EB] px-5 text-xs font-bold text-white shadow-md hover:bg-[#1D4ED8] cursor-pointer"
              >
                Find a Plan
              </button>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {savedPlans.map((plan) => (
                <div
                  key={plan.id}
                  className="flex items-center justify-between gap-3 rounded-[22px] border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#121620]"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedDetailPlanId(plan.id)}
                    className="flex min-w-0 flex-1 items-center gap-3.5 text-left cursor-pointer"
                  >
                    <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-900">
                      {plan.coverImageUrl ? (
                        <img
                          src={plan.coverImageUrl}
                          alt={plan.title}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="h-full w-full bg-gradient-to-br from-[#0F1E4A] to-[#2563EB]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-blue-600 dark:text-blue-400 tabular-nums">
                        {plan.durationDays} Days · {plan.authorName}
                      </p>
                      <h3 className="mt-0.5 truncate font-display text-sm font-bold text-slate-950 dark:text-white sm:text-base">
                        {plan.title}
                      </h3>
                      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                        {plan.subtitle}
                      </p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedDetailPlanId(plan.id)}
                      aria-label={`Open ${plan.title}`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      <Play className="h-4 w-4 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleSave(plan)}
                      aria-label={`Remove ${plan.title} from saved`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeHubTab === 'completed' && (
        <section aria-label="Completed study plans" className="space-y-3.5">
          {completedPlans.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-[#121620]">
              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
              <h2 className="mt-3 font-display text-lg font-bold text-slate-950 dark:text-white">
                No completed plans yet
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Finish every authored day of an active plan to earn your completion badge and 5-star review record.
              </p>
              <button
                type="button"
                onClick={() => setActiveHubTab('find_plans')}
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#2563EB] px-5 text-xs font-bold text-white shadow-md hover:bg-[#1D4ED8] cursor-pointer"
              >
                Explore Plans
              </button>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {completedPlans.map((plan) => {
                const sub = subByPlanId.get(plan.id);
                const currentRating = sub?.rating ?? 5;
                return (
                  <article
                    key={plan.id}
                    className="rounded-[22px] border border-emerald-200/80 bg-white p-4 shadow-sm dark:border-emerald-800/50 dark:bg-[#121620]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setActiveOverviewPlanId(plan.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                          <CheckCircle2 className="h-6 w-6" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-600 dark:text-emerald-400">
                            Completed{' '}
                            {sub?.completedAt
                              ? `· ${new Date(sub.completedAt).toLocaleDateString()}`
                              : ''}
                          </p>
                          <h3 className="mt-0.5 truncate font-display text-base font-bold text-slate-950 dark:text-white">
                            {plan.title}
                          </h3>
                        </div>
                      </button>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Your Rating
                      </span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() =>
                              void onCompleteStudyPlan({ planId: plan.id, rating: star })
                            }
                            aria-label={`Set rating ${star} stars for ${plan.title}`}
                            className="p-1 text-amber-500 transition hover:scale-110 cursor-pointer"
                          >
                            <Star
                              className={`h-4 w-4 ${
                                star <= currentRating
                                  ? 'fill-amber-400'
                                  : 'text-slate-300 dark:text-slate-700'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
