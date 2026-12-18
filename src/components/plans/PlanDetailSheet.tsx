import { useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Calendar,
  CheckCircle2,
  Eye,
  Headphones,
  Play,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  PlanCategoryRecord,
  PlanStudyMode,
  StudyPlanRecord,
  UserPlanSubscriptionRecord,
} from '../../types/backend';
import { formatCompletionCount, getPlanCategoryNames } from './planUiUtils';

interface PlanDetailSheetProps {
  plan: StudyPlanRecord;
  categories: PlanCategoryRecord[];
  subscription?: UserPlanSubscriptionRecord;
  isSubscribed: boolean;
  isSaved: boolean;
  onBack: () => void;
  onOpenOverview: () => void;
  onToggleSave: () => void;
  onSampleDayOne: () => void;
  onStartPlan: (studyMode: PlanStudyMode, visibleToFriends: boolean) => Promise<void>;
}

export function PlanDetailSheet({
  plan,
  categories,
  subscription,
  isSubscribed,
  isSaved,
  onBack,
  onOpenOverview,
  onToggleSave,
  onSampleDayOne,
  onStartPlan,
}: PlanDetailSheetProps) {
  const [showStartModal, setShowStartModal] = useState(false);
  const [studyMode, setStudyMode] = useState<PlanStudyMode>(subscription?.studyMode ?? 'solo');
  const [visibleToFriends, setVisibleToFriends] = useState<boolean>(
    subscription?.visibleToFriends ?? true
  );
  const [starting, setStarting] = useState(false);

  const { parents, subs } = getPlanCategoryNames(plan, categories);

  const handleConfirmStart = async () => {
    setStarting(true);
    try {
      await onStartPlan(studyMode, visibleToFriends);
      setShowStartModal(false);
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="min-w-0 space-y-5">
      {/* Back navigation */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-800 transition hover:border-blue-400 dark:border-slate-700 dark:bg-[#121620] dark:text-slate-100 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Plans
        </button>

        <button
          type="button"
          onClick={onToggleSave}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition cursor-pointer ${
            isSaved
              ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30'
              : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-[#121620] dark:text-slate-200'
          }`}
        >
          <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
          <span>{isSaved ? 'Saved' : 'Save for Later'}</span>
        </button>
      </div>

      {/* Hero Cover + Plan Overview Card */}
      <article className="overflow-hidden rounded-[26px] border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-[#121620]">
        <div className="relative aspect-[16/9] max-h-[340px] w-full overflow-hidden bg-slate-950">
          {plan.coverImageUrl ? (
            <img
              src={plan.coverImageUrl}
              alt={plan.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-[#0F1E4A] via-[#172554] to-[#2563EB]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />

          <div className="absolute right-5 bottom-5 left-5 text-white">
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-blue-200">
              {parents.map((c) => c.name).join(' · ') || 'Guided Study Plan'}
              {subs.length > 0 ? ` / ${subs.map((s) => s.name).join(', ')}` : ''}
            </p>
            <h1 className="mt-1.5 font-display text-2xl font-bold leading-tight sm:text-3xl">
              {plan.title}
            </h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-slate-200 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-blue-300" />
                {plan.durationDays} {plan.durationDays === 1 ? 'Day' : 'Days'}
              </span>
              <span>· {formatCompletionCount(plan.completionCount)}</span>
              {plan.hasVideo && (
                <span className="inline-flex items-center gap-1 text-blue-200">
                  <Video className="h-3.5 w-3.5" />
                  Video Explanations
                </span>
              )}
              {plan.hasAudio && (
                <span className="inline-flex items-center gap-1 text-blue-200">
                  <Headphones className="h-3.5 w-3.5" />
                  Audio Narration
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-6 p-5 sm:p-6">
          {/* Primary CTAs */}
          <div className="flex flex-wrap items-center gap-3">
            {isSubscribed ? (
              <button
                type="button"
                onClick={onOpenOverview}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-md transition hover:bg-emerald-700 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Currently Subscribed · Continue Plan</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowStartModal(true)}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-5 text-sm font-bold text-white shadow-md shadow-blue-600/25 transition hover:bg-[#1D4ED8] cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Start Plan</span>
              </button>
            )}

            <button
              type="button"
              onClick={onSampleDayOne}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-5 text-sm font-bold text-slate-800 transition hover:border-blue-500 hover:text-blue-700 dark:border-slate-700 dark:bg-[#0D111A] dark:text-slate-100 cursor-pointer"
            >
              <Eye className="h-4 w-4" />
              <span>Sample Day 1</span>
            </button>
          </div>

          {/* Plan Description */}
          <div>
            <h2 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
              About This Plan
            </h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {plan.description}
            </p>
            {plan.durationDays > plan.days.length && (
              <p className="mt-2 text-xs font-medium text-blue-600 dark:text-blue-400">
                Includes {plan.days.length} authored daily sessions ready to read now (Week 1 of {plan.durationDays}-day syllabus).
              </p>
            )}
          </div>

          {/* About the Author / Legal Expert Card */}
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-[#0D111A]">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] font-display text-base font-bold text-white">
                {(plan.authorName || 'CL').slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  About the Author / Legal Expert
                </p>
                <p className="mt-0.5 font-display text-sm font-bold text-slate-950 dark:text-white">
                  {plan.authorName}
                </p>
                <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  {plan.authorRole}
                </p>
                {plan.authorBio && (
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {plan.authorBio}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </article>

      {/* Start Plan Modal */}
      {showStartModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="start-plan-modal-title"
        >
          <div className="w-full max-w-md rounded-[26px] border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-[#121620] sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-blue-600 dark:text-blue-400">
                  Begin Study Plan
                </p>
                <h2
                  id="start-plan-modal-title"
                  className="mt-1 font-display text-lg font-bold text-slate-950 dark:text-white"
                >
                  {plan.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowStartModal(false)}
                aria-label="Close start plan dialog"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                How would you like to read?
              </p>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setStudyMode('solo')}
                  className={`flex min-h-[76px] flex-col items-start justify-between rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                    studyMode === 'solo'
                      ? 'border-[#2563EB] bg-blue-50 text-blue-950 dark:bg-blue-500/15 dark:text-white'
                      : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#0D111A] dark:text-slate-200'
                  }`}
                >
                  <User className="h-4 w-4 text-[#2563EB] dark:text-blue-400" />
                  <div>
                    <p className="text-xs font-bold">By Myself</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Solo pace</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setStudyMode('group')}
                  className={`flex min-h-[76px] flex-col items-start justify-between rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                    studyMode === 'group'
                      ? 'border-[#2563EB] bg-blue-50 text-blue-950 dark:bg-blue-500/15 dark:text-white'
                      : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#0D111A] dark:text-slate-200'
                  }`}
                >
                  <Users className="h-4 w-4 text-[#2563EB] dark:text-blue-400" />
                  <div>
                    <p className="text-xs font-bold">With Study Group</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Circle cohort</p>
                  </div>
                </button>
              </div>

              <label className="mt-2 flex min-h-[48px] items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-[#0D111A] cursor-pointer">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Visible to Friends
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Share your daily streak in Civic Circle
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={visibleToFriends}
                  onChange={(e) => setVisibleToFriends(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={starting}
              onClick={() => void handleConfirmStart()}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-[#2563EB] px-5 text-sm font-bold text-white shadow-md shadow-blue-600/25 transition hover:bg-[#1D4ED8] disabled:opacity-60 cursor-pointer"
            >
              {starting ? 'Starting Plan…' : 'Start Plan Now'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
