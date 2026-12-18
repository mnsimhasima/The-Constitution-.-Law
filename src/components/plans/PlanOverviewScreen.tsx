import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Play,
  Video,
} from 'lucide-react';
import type {
  PlanDayItemRecord,
  PlanDayRecord,
  StudyPlanRecord,
  UserPlanProgressRecord,
  UserPlanSubscriptionRecord,
} from '../../types/backend';
import {
  formatPlanItemTypeLabel,
  getPlanProgressSummary,
  isPlanDayCompleted,
} from './planUiUtils';

interface PlanOverviewScreenProps {
  plan: StudyPlanRecord;
  subscription?: UserPlanSubscriptionRecord;
  progressList: UserPlanProgressRecord[];
  isSaved: boolean;
  onBack: () => void;
  onToggleSave: () => void;
  onToggleItemComplete: (dayId: string, itemId: string, nextDone: boolean) => Promise<void>;
  onOpenSequentialItem: (dayNumber: number, itemIndex: number) => void;
}

export function PlanOverviewScreen({
  plan,
  subscription,
  progressList,
  isSaved,
  onBack,
  onToggleSave,
  onToggleItemComplete,
  onOpenSequentialItem,
}: PlanOverviewScreenProps) {
  const activeDays = useMemo(
    () => plan.days.filter((d) => !d.isDeleted).sort((a, b) => a.dayNumber - b.dayNumber),
    [plan.days]
  );

  const initialDayNum = useMemo(() => {
    const firstIncomplete = activeDays.find((d) => !isPlanDayCompleted(d, progressList));
    return firstIncomplete?.dayNumber ?? activeDays[0]?.dayNumber ?? 1;
  }, [activeDays, progressList]);

  const [selectedDayNum, setSelectedDayNum] = useState<number>(initialDayNum);

  const selectedDay: PlanDayRecord | undefined =
    activeDays.find((d) => d.dayNumber === selectedDayNum) ?? activeDays[0];

  const stats = useMemo(
    () => getPlanProgressSummary(plan, progressList),
    [plan, progressList]
  );

  // Calculate "ON TRACK!" vs days behind from subscription start date
  const trackStatus = useMemo(() => {
    if (subscription?.status === 'completed') {
      return { label: 'COMPLETED', isBehind: false };
    }
    if (!subscription?.startedAt) {
      return { label: 'ON TRACK!', isBehind: false };
    }
    const elapsedDays = Math.max(
      1,
      Math.floor((Date.now() - new Date(subscription.startedAt).getTime()) / 86400000) + 1
    );
    const expectedDone = Math.min(activeDays.length, elapsedDays - 1);
    const behind = expectedDone - stats.completedDays;
    if (behind > 0) {
      return {
        label: `CATCH UP · ${behind} ${behind === 1 ? 'DAY' : 'DAYS'} BEHIND`,
        isBehind: true,
      };
    }
    return { label: 'ON TRACK!', isBehind: false };
  }, [activeDays.length, stats.completedDays, subscription]);

  const selectedDayItems: PlanDayItemRecord[] = useMemo(() => {
    if (!selectedDay) return [];
    const items = selectedDay.items.filter((it) => !it.isDeleted);
    if (items.length > 0) return items;
    // Synthesize commentary card if day has commentary/video but no explicit item rows
    return [
      {
        id: `${selectedDay.id}-commentary-auto`,
        planDayId: selectedDay.id,
        planId: plan.id,
        itemOrder: 1,
        itemType: 'video_commentary',
        title: selectedDay.title,
        subtitle: selectedDay.subtitle || 'Daily Video & Commentary',
        bookId: 'india-constitution',
        chapterId: 'in-part3',
        clauseId: 'in-art-21',
        articleRef: '',
        caseName: '',
        legalSections: '',
        previousContext: '',
        legalIssues: '',
        resolution: '',
        readingText: selectedDay.commentaryText,
        videoUrl: selectedDay.explanationVideoUrl,
        audioUrl: selectedDay.audioUrl,
        durationMinutes: selectedDay.estimatedMinutes,
        isDeleted: false,
        createdAt: selectedDay.createdAt,
        updatedAt: selectedDay.updatedAt,
      },
    ];
  }, [plan.id, selectedDay]);

  const firstIncompleteIdx = useMemo(() => {
    const idx = selectedDayItems.findIndex(
      (it) => !progressList.some((p) => p.planDayId === selectedDay?.id && p.planDayItemId === it.id && p.isCompleted)
    );
    return idx >= 0 ? idx : 0;
  }, [progressList, selectedDay?.id, selectedDayItems]);

  return (
    <div className="min-w-0 space-y-5 pb-24">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-800 transition hover:border-blue-400 dark:border-slate-700 dark:bg-[#121620] dark:text-slate-100 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          My Plans
        </button>

        <button
          type="button"
          onClick={onToggleSave}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition cursor-pointer ${
            isSaved
              ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-500/15 dark:text-amber-300'
              : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-[#121620] dark:text-slate-200'
          }`}
        >
          <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
          <span>{isSaved ? 'Saved' : 'Save'}</span>
        </button>
      </div>

      {/* Plan Banner */}
      <section className="overflow-hidden rounded-[24px] border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-[#121620]">
        <div className="relative h-36 w-full overflow-hidden bg-slate-900 sm:h-44">
          {plan.coverImageUrl ? (
            <img
              src={plan.coverImageUrl}
              alt={plan.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-[#0F1E4A] to-[#2563EB]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent" />
          <div className="absolute right-4 bottom-4 left-4 text-white">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-blue-200">
              {subscription?.studyMode === 'group' ? 'Study Group Cohort' : 'Personal Study Plan'} · {stats.percentage}% Complete
            </p>
            <h1 className="mt-1 line-clamp-2 font-display text-xl font-bold leading-snug sm:text-2xl">
              {plan.title}
            </h1>
          </div>
        </div>

        {/* Horizontal Day Selector Strip */}
        <div className="border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {activeDays.map((day) => {
              const active = day.dayNumber === selectedDay?.dayNumber;
              const done = isPlanDayCompleted(day, progressList);
              return (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => setSelectedDayNum(day.dayNumber)}
                  className={`relative flex min-h-[58px] min-w-[70px] shrink-0 flex-col items-center justify-center rounded-2xl border px-3 transition cursor-pointer ${
                    active
                      ? 'border-[#2563EB] bg-blue-50 text-[#2563EB] ring-1 ring-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300'
                      : done
                        ? 'border-emerald-300 bg-emerald-50/70 text-emerald-800 dark:border-emerald-700/70 dark:bg-emerald-950/30 dark:text-emerald-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400 dark:border-slate-800 dark:bg-[#0D111A] dark:text-slate-300'
                  }`}
                >
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.1em]">
                    Day
                  </span>
                  <span className="font-display text-base font-bold tabular-nums">
                    {day.dayNumber}
                  </span>
                  {done && (
                    <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white shadow">
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                  )}
                </button>
              );
            })}
            {plan.durationDays > activeDays.length && (
              <div className="flex min-h-[58px] shrink-0 items-center rounded-2xl border border-dashed border-slate-300 px-3.5 text-left dark:border-slate-700">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase text-slate-400">
                    Syllabus
                  </p>
                  <p className="font-mono text-xs font-bold tabular-nums text-slate-500 dark:text-slate-400">
                    {activeDays.length}/{plan.durationDays} Days
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Progress Header + Daily Checklist */}
        {selectedDay && (
          <div className="space-y-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-xs font-bold tabular-nums text-slate-500 dark:text-slate-400">
                  Day {selectedDay.dayNumber} of {plan.durationDays}
                </p>
                <h2 className="mt-0.5 font-display text-lg font-bold text-slate-950 dark:text-white">
                  {selectedDay.title}
                </h2>
                {selectedDay.subtitle && (
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {selectedDay.subtitle}
                  </p>
                )}
              </div>

              <span
                className={`rounded-lg px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.12em] ${
                  trackStatus.isBehind
                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                }`}
              >
                {trackStatus.label}
              </span>
            </div>

            {/* Interactive Checklist Items */}
            <div className="space-y-2.5">
              {selectedDayItems.map((item, idx) => {
                const done = progressList.some(
                  (p) =>
                    p.planDayId === selectedDay.id &&
                    p.planDayItemId === item.id &&
                    p.isCompleted
                );
                const hasVideo =
                  Boolean(item.videoUrl) ||
                  (item.itemType === 'video_commentary' && Boolean(selectedDay.explanationVideoUrl));

                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-3.5 transition hover:border-blue-400 dark:border-slate-800 dark:bg-[#0D111A]"
                  >
                    <button
                      type="button"
                      onClick={() => void onToggleItemComplete(selectedDay.id, item.id, !done)}
                      aria-label={done ? `Mark ${item.title} incomplete` : `Mark ${item.title} complete`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#2563EB] transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40 cursor-pointer"
                    >
                      {done ? (
                        <CheckCircle2 className="h-6 w-6 fill-[#2563EB] text-white" />
                      ) : (
                        <Circle className="h-6 w-6 text-slate-300 dark:text-slate-600" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenSequentialItem(selectedDay.dayNumber, idx)}
                      className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-blue-600 dark:text-blue-400">
                          <span>{formatPlanItemTypeLabel(item.itemType)}</span>
                          {hasVideo && (
                            <span className="inline-flex items-center gap-1 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] text-blue-800 dark:bg-blue-500/20 dark:text-blue-300">
                              <Video className="h-3 w-3" />
                              Video
                            </span>
                          )}
                          <span className="tabular-nums text-slate-400">
                            · {item.durationMinutes} min
                          </span>
                        </div>
                        <p
                          className={`mt-0.5 truncate font-display text-sm font-bold ${
                            done
                              ? 'text-slate-400 line-through dark:text-slate-500'
                              : 'text-slate-950 dark:text-white'
                          }`}
                        >
                          {item.title}
                        </p>
                        {item.subtitle && (
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {item.subtitle}
                          </p>
                        )}
                      </div>

                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Floating Bottom Start Reading CTA */}
      {selectedDay && (
        <div className="sticky bottom-20 z-20 flex justify-center pt-1 lg:bottom-6">
          <button
            type="button"
            onClick={() => onOpenSequentialItem(selectedDay.dayNumber, firstIncompleteIdx)}
            className="inline-flex min-h-[52px] w-full max-w-md items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-6 text-sm font-bold text-white shadow-xl shadow-blue-600/30 transition hover:bg-[#1D4ED8] cursor-pointer"
          >
            {selectedDay.explanationVideoUrl ? (
              <Play className="h-4 w-4 fill-current" />
            ) : (
              <BookOpen className="h-4 w-4" />
            )}
            <span>
              Start Reading · Day {selectedDay.dayNumber}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
