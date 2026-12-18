import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Gavel,
  Headphones,
  MoreHorizontal,
  Share2,
  Star,
  Video,
  X,
} from 'lucide-react';
import type {
  PlanDayItemRecord,
  PlanDayRecord,
  StudyPlanRecord,
  UserPlanProgressRecord,
} from '../../types/backend';
import type { LawBook } from '../../types/library';
import { formatPlanItemTypeLabel } from './planUiUtils';

interface PlanReaderFlowModalProps {
  plan: StudyPlanRecord;
  dayNumber: number;
  initialItemIndex: number;
  isSampleMode?: boolean;
  books: LawBook[];
  progressList: UserPlanProgressRecord[];
  onClose: () => void;
  onMarkItemComplete: (dayId: string, itemId: string, isCompleted: boolean) => Promise<void>;
  onSelectNextDay: (nextDayNumber: number) => void;
  onCompletePlan: (rating?: number) => Promise<void>;
  onOpenReader: (bookId: string, chapterId: string, clauseId?: string) => void;
  onPlayChapterAudio: (bookId: string, chapterId: string, startClauseIndex?: number) => void;
}

export function PlanReaderFlowModal({
  plan,
  dayNumber,
  initialItemIndex,
  isSampleMode = false,
  books,
  progressList,
  onClose,
  onMarkItemComplete,
  onSelectNextDay,
  onCompletePlan,
  onOpenReader,
  onPlayChapterAudio,
}: PlanReaderFlowModalProps) {
  const activeDays = useMemo(
    () => plan.days.filter((d) => !d.isDeleted).sort((a, b) => a.dayNumber - b.dayNumber),
    [plan.days]
  );

  const day: PlanDayRecord | undefined =
    activeDays.find((d) => d.dayNumber === dayNumber) ?? activeDays[0];

  const items: PlanDayItemRecord[] = useMemo(() => {
    if (!day) return [];
    const list = day.items.filter((it) => !it.isDeleted).sort((a, b) => a.itemOrder - b.itemOrder);
    if (list.length > 0) return list;
    return [
      {
        id: `${day.id}-commentary-auto`,
        planDayId: day.id,
        planId: plan.id,
        itemOrder: 1,
        itemType: 'video_commentary',
        title: day.title,
        subtitle: day.subtitle || 'Daily Explanation',
        bookId: 'india-constitution',
        chapterId: 'in-part3',
        clauseId: 'in-art-21',
        articleRef: '',
        caseName: '',
        legalSections: '',
        previousContext: '',
        legalIssues: '',
        resolution: '',
        readingText: day.commentaryText,
        videoUrl: day.explanationVideoUrl,
        audioUrl: day.audioUrl,
        durationMinutes: day.estimatedMinutes,
        isDeleted: false,
        createdAt: day.createdAt,
        updatedAt: day.updatedAt,
      },
    ];
  }, [day, plan.id]);

  const [stepIndex, setStepIndex] = useState<number>(
    Math.min(Math.max(0, initialItemIndex), Math.max(0, items.length - 1))
  );
  const [showCompletionScreen, setShowCompletionScreen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [rating, setRating] = useState<number>(5);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);

  if (!day || items.length === 0) {
    return null;
  }

  const currentItem = items[stepIndex] ?? items[0];
  const currentVideoUrl =
    currentItem.videoUrl ||
    (currentItem.itemType === 'video_commentary' ? day.explanationVideoUrl : undefined);
  const nextDay = activeDays.find((d) => d.dayNumber > day.dayNumber);
  const isFinalAuthoredDay = !nextDay;

  const isCurrentDone = progressList.some(
    (p) =>
      p.planDayId === day.id && p.planDayItemId === currentItem.id && p.isCompleted
  );

  const handleOpenLinkedBook = () => {
    const bookId = currentItem.bookId || 'india-constitution';
    const chapterId = currentItem.chapterId || 'in-part3';
    onClose();
    onOpenReader(bookId, chapterId, currentItem.clauseId || undefined);
  };

  const handlePlayAudio = () => {
    const book = books.find((b) => b.id === currentItem.bookId);
    const chapter = book?.chapters.find((c) => c.id === currentItem.chapterId);
    const clauseIdx = Math.max(
      0,
      chapter?.clauses.findIndex((cl) => cl.id === currentItem.clauseId) ?? 0
    );
    onPlayChapterAudio(
      currentItem.bookId || 'india-constitution',
      currentItem.chapterId || 'in-part3',
      clauseIdx
    );
  };

  const handleAdvance = async () => {
    if (!isSampleMode) {
      await onMarkItemComplete(day.id, currentItem.id, true);
    }
    if (stepIndex + 1 < items.length) {
      setStepIndex(stepIndex + 1);
      setMenuOpen(false);
    } else {
      setShowCompletionScreen(true);
      setMenuOpen(false);
    }
  };

  const handleShare = async () => {
    const text = `I just completed Day ${day.dayNumber} of "${plan.title}" on The Constitution & Law.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: plan.title, text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setShareToast('Progress summary copied to clipboard.');
        setTimeout(() => setShareToast(null), 2600);
      }
    } catch {
      // User canceled share
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#F8FAFC] text-slate-950 dark:bg-[#090B10] dark:text-[#F4F7FC]"
      role="dialog"
      aria-modal="true"
      aria-label={plan.title}
    >
      {/* Top Bar */}
      <header className="shrink-0 border-b border-slate-200 bg-white pt-[var(--safe-top)] dark:border-slate-800 dark:bg-[#121620]">
        <div className="flex h-14 items-center justify-between gap-3 px-4">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close reading session"
          className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1 text-center">
          <p className="truncate font-display text-sm font-bold">
            {showCompletionScreen ? `Day ${day.dayNumber} Complete` : currentItem.title}
          </p>
          <p className="font-mono text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
            {showCompletionScreen
              ? `${plan.title}`
              : `${stepIndex + 1} of ${items.length} · Day ${day.dayNumber}`}
          </p>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Session options"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 z-30 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-[#161B26]">
              {!isSampleMode && (
                <button
                  type="button"
                  onClick={() => {
                    void onMarkItemComplete(day.id, currentItem.id, !isCurrentDone);
                    setMenuOpen(false);
                  }}
                  className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4 text-[#2563EB]" />
                  <span>{isCurrentDone ? 'Mark Incomplete' : 'Mark Step Complete'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenLinkedBook}
                className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <BookOpen className="h-4 w-4 text-[#2563EB]" />
                <span>Read Full Chapter / Judgment</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void handleShare();
                }}
                className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Share2 className="h-4 w-4 text-[#2563EB]" />
                <span>Share Day Summary</span>
              </button>
            </div>
          )}
        </div>
        </div>
      </header>

      {/* Main Scrollable Stage */}
      <main className="flex-1 overflow-y-auto px-4 py-6">
        {showCompletionScreen ? (
          <div className="mx-auto flex max-w-md flex-col items-center py-6 text-center">
            <div className="relative h-32 w-52 overflow-hidden rounded-2xl border border-slate-200 shadow-lg dark:border-slate-700">
              {plan.coverImageUrl ? (
                <img
                  src={plan.coverImageUrl}
                  alt={plan.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full bg-gradient-to-br from-[#0F1E4A] to-[#2563EB]" />
              )}
              <div className="absolute inset-0 flex items-center justify-center bg-slate-950/35">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xl">
                  <Check className="h-8 w-8 stroke-[3]" />
                </span>
              </div>
            </div>

            <p className="mt-5 font-mono text-xs font-bold uppercase tracking-[0.14em] text-emerald-600 dark:text-emerald-400">
              {isSampleMode ? 'Sample Preview Complete' : 'Daily Milestone Reached'}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold sm:text-3xl">
              Day {day.dayNumber} complete!
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {isSampleMode
                ? `You finished previewing Day 1 of "${plan.title}". Subscribe to unlock your daily progress tracker.`
                : isFinalAuthoredDay
                  ? `Outstanding work completing all authored sessions in "${plan.title}". Rate this plan to save it to your Completed shelf.`
                  : `Great consistency! Continue to Day ${nextDay.dayNumber} whenever you are ready.`}
            </p>

            {/* 5-Star Rating when completing final authored day */}
            {!isSampleMode && isFinalAuthoredDay && (
              <div className="mt-5 w-full rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#121620]">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {ratingSubmitted ? 'Thank you for your rating!' : 'Rate This Study Plan'}
                </p>
                <div className="mt-2.5 flex items-center justify-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      aria-label={`Rate ${star} stars`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-amber-500 transition hover:scale-110 cursor-pointer"
                    >
                      <Star className={`h-6 w-6 ${star <= rating ? 'fill-amber-400' : 'text-slate-300 dark:text-slate-600'}`} />
                    </button>
                  ))}
                </div>
                {!ratingSubmitted && (
                  <button
                    type="button"
                    onClick={() => {
                      setRatingSubmitted(true);
                      void onCompletePlan(rating);
                    }}
                    className="mt-3 min-h-[44px] w-full rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    Finish &amp; Move to Completed
                  </button>
                )}
              </div>
            )}

            <div className="mt-6 flex w-full flex-col gap-3">
              {!isSampleMode && nextDay && (
                <button
                  type="button"
                  onClick={() => {
                    setShowCompletionScreen(false);
                    setStepIndex(0);
                    onSelectNextDay(nextDay.dayNumber);
                  }}
                  className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-5 text-sm font-bold text-white shadow-lg shadow-blue-600/25 hover:bg-[#1D4ED8] cursor-pointer"
                >
                  <span>Continue to Day {nextDay.dayNumber}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleShare()}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-800 hover:border-blue-400 dark:border-slate-700 dark:bg-[#121620] dark:text-slate-100 cursor-pointer"
              >
                <Share2 className="h-4 w-4" />
                <span>Share Completion</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="flex min-h-[44px] w-full items-center justify-center rounded-2xl text-xs font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                Return to Plan Overview
              </button>
            </div>

            {shareToast && (
              <p className="mt-3 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                {shareToast}
              </p>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-5">
            {/* Embedded Explanation Video Player when video is attached */}
            {currentVideoUrl && (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-lg dark:border-slate-800">
                <video
                  key={currentVideoUrl}
                  src={currentVideoUrl}
                  poster={plan.coverImageUrl}
                  controls
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full bg-black object-contain"
                />
                <div className="flex items-center justify-between bg-slate-900 px-4 py-2 text-xs text-slate-200">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Video className="h-3.5 w-3.5 text-blue-400" />
                    Explanation Video · Day {day.dayNumber}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">CMS Curated Media</span>
                </div>
              </div>
            )}

            {/* Step Heading & Metadata */}
            <div>
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-blue-600 dark:text-blue-400">
                {formatPlanItemTypeLabel(currentItem.itemType)}
                {currentItem.articleRef ? ` · ${currentItem.articleRef}` : ''}
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold leading-tight text-slate-950 dark:text-white">
                {currentItem.title}
              </h1>
              {currentItem.subtitle && (
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {currentItem.subtitle}
                </p>
              )}
            </div>

            {/* Structured Case Law Breakdown if Case Law item */}
            {currentItem.itemType === 'case_law' && (
              <div className="space-y-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/60 p-4 dark:border-indigo-800/60 dark:bg-indigo-950/30 sm:p-5">
                <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.12em] text-indigo-700 dark:text-indigo-300">
                  <Gavel className="h-4 w-4" />
                  <span>{currentItem.caseName || currentItem.title}</span>
                </div>
                {currentItem.legalSections && (
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
                      Constitutional Articles / Statutory Sections
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                      {currentItem.legalSections}
                    </p>
                  </div>
                )}
                {currentItem.previousContext && (
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
                      Previous Case Background
                    </p>
                    <p className="mt-0.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {currentItem.previousContext}
                    </p>
                  </div>
                )}
                {currentItem.legalIssues && (
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
                      Core Legal Issues
                    </p>
                    <p className="mt-0.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {currentItem.legalIssues}
                    </p>
                  </div>
                )}
                {currentItem.resolution && (
                  <div className="rounded-xl bg-white p-3.5 shadow-sm dark:bg-[#0D111A]">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-400">
                      Final Resolution / Judgment
                    </p>
                    <p className="mt-1 text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                      {currentItem.resolution}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Primary Reading / Commentary Body */}
            <article className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#121620]">
              {currentItem.itemType === 'video_commentary' ? (
                <div className="space-y-4">
                  <p className="whitespace-pre-line text-base leading-relaxed text-slate-800 dark:text-slate-200">
                    {day.commentaryText || currentItem.readingText}
                  </p>
                  {day.authorNote && (
                    <div className="rounded-xl bg-blue-50/70 p-3.5 text-xs leading-relaxed text-blue-950 dark:bg-blue-950/30 dark:text-blue-200">
                      <span className="font-bold">Study Reflection: </span>
                      {day.authorNote}
                    </div>
                  )}
                  <div className="border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {plan.authorName}
                    </span>{' '}
                    · {plan.authorRole}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {currentItem.readingText && (
                    <p className="whitespace-pre-line text-base leading-relaxed text-slate-800 dark:text-slate-200">
                      {currentItem.readingText}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={handleOpenLinkedBook}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-bold text-white transition hover:bg-[#2563EB] dark:bg-white dark:text-slate-950 dark:hover:bg-blue-500 dark:hover:text-white cursor-pointer"
                    >
                      <BookOpen className="h-4 w-4" />
                      <span>Read Full Chapter / Judgment</span>
                    </button>

                    <button
                      type="button"
                      onClick={handlePlayAudio}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 text-xs font-bold text-blue-700 transition hover:bg-blue-600 hover:text-white dark:border-blue-800 dark:bg-blue-500/15 dark:text-blue-300 cursor-pointer"
                    >
                      <Headphones className="h-4 w-4" />
                      <span>Listen Audio</span>
                    </button>
                  </div>
                </div>
              )}
            </article>
          </div>
        )}
      </main>

      {/* Bottom Sequential Footer */}
      {!showCompletionScreen && (
        <footer className="shrink-0 border-t border-slate-200 bg-white px-4 pt-3 pb-[calc(0.75rem+var(--safe-bottom))] dark:border-slate-800 dark:bg-[#121620]">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
            <button
              type="button"
              disabled={stepIndex === 0}
              onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
              className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl border border-slate-200 px-4 text-xs font-bold text-slate-700 transition hover:border-blue-400 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              Previous
            </button>

            <button
              type="button"
              onClick={() => void handleAdvance()}
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 text-sm font-bold text-white shadow-md shadow-blue-600/20 transition hover:bg-[#1D4ED8] cursor-pointer"
            >
              <span>
                {stepIndex + 1 < items.length
                  ? isSampleMode
                    ? 'Next Step'
                    : 'Mark Complete & Next'
                  : `Finish Day ${day.dayNumber}`}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
