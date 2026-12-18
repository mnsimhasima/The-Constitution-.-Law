import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  Headphones,
  Library,
  Play,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  AMBEDKAR_AUDIO_COVER,
  AMBEDKAR_HISTORY_COVER,
  clampTourStepIndex,
  getNextTourStepIndex,
  getPrevTourStepIndex,
  WELCOME_TOUR_STEPS,
  type WelcomeTourActionKind,
  type WelcomeTourStep,
} from '../utils/welcomeTour';

interface TourCoverArtworkProps {
  step: WelcomeTourStep;
}

function TourCoverArtwork({ step }: TourCoverArtworkProps) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [step.coverImage]);

  return (
    <div className="relative flex aspect-[3/4] w-full max-w-[240px] shrink-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-[#0B1328] shadow-xl dark:border-slate-700/80 sm:max-w-[260px]">
      {!imageFailed ? (
        <img
          src={step.coverImage}
          alt={step.coverAlt}
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0F1E4A] via-[#172554] to-[#1E3A8A] p-5 text-center text-white">
          <BookOpen className="h-9 w-9 text-amber-300" />
          <p className="mt-3 font-display text-sm font-bold leading-snug">{step.coverTitle}</p>
        </div>
      )}

      {/* Measured contrast scrim for crisp 4.5:1 legibility */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent"
      />

      <div className="absolute inset-x-0 bottom-0 p-4 text-white">
        <p className="font-display text-sm font-bold leading-snug">{step.coverTitle}</p>
        <p className="mt-1 text-[11px] font-medium text-slate-200">{step.coverMeta}</p>
      </div>
    </div>
  );
}

interface WelcomeTourBannerProps {
  onStartTour: () => void;
  onDismiss: () => void;
}

/**
 * Compact, non-blocking inline invitation shown to first-time readers on Studio
 * featuring Dr. B. R. Ambedkar's cover art and 1-tap tour launch.
 */
export function WelcomeTourBanner({ onStartTour, onDismiss }: WelcomeTourBannerProps) {
  const [thumbError, setThumbError] = useState(false);

  return (
    <section
      aria-label="New reader welcome tour"
      data-testid="welcome-tour-banner"
      className="relative overflow-hidden rounded-[24px] border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#121620] sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-[#0F1E4A] shadow-sm dark:border-slate-700">
            {!thumbError ? (
              <img
                src={AMBEDKAR_AUDIO_COVER}
                alt="Dr. B. R. Ambedkar Constitutional Studio cover"
                referrerPolicy="no-referrer"
                onError={() => setThumbError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-amber-300">
                <BookOpen className="h-5 w-5" />
              </div>
            )}
          </div>

          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-600 dark:text-blue-400">
              New User Guide · 3 Quick Steps
            </p>
            <h2 className="mt-0.5 font-display text-base font-bold text-slate-950 dark:text-white">
              Tour Books &amp; Structures and Studio Audio Playback
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              See how multilingual Master Books, Ambedkar’s biography, and 1-to-1 manual audio work together.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
          <button
            type="button"
            onClick={onStartTour}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#0C1018] px-4 py-2 text-xs font-bold text-white transition duration-150 hover:bg-[#1E293B] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] cursor-pointer"
          >
            <Compass className="h-4 w-4 shrink-0" />
            Start Welcome Tour
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss welcome tour banner"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition duration-150 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
}

interface WelcomeTourModalProps {
  isOpen: boolean;
  initialStepIndex?: number;
  onClose: (markCompleted: boolean) => void;
  onTriggerAction: (actionKind: WelcomeTourActionKind) => void;
}

export function WelcomeTourModal({
  isOpen,
  initialStepIndex = 0,
  onClose,
  onTriggerAction,
}: WelcomeTourModalProps) {
  const [stepIndex, setStepIndex] = useState(() => clampTourStepIndex(initialStepIndex));
  const [secondaryCoverFailed, setSecondaryCoverFailed] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setStepIndex(clampTourStepIndex(initialStepIndex));
    }
  }, [isOpen, initialStepIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose(true);
      } else if (event.key === 'ArrowRight') {
        setStepIndex((prev) => getNextTourStepIndex(prev));
      } else if (event.key === 'ArrowLeft') {
        setStepIndex((prev) => getPrevTourStepIndex(prev));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeStep = WELCOME_TOUR_STEPS[clampTourStepIndex(stepIndex)];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === WELCOME_TOUR_STEPS.length - 1;

  const renderActionIcon = (kind: WelcomeTourActionKind) => {
    if (kind === 'open-books-structures') return <Library className="h-4 w-4 shrink-0" />;
    if (kind === 'play-manual-audio') return <Play className="h-4 w-4 shrink-0" />;
    return <BookOpen className="h-4 w-4 shrink-0" />;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-tour-title"
      data-testid="welcome-tour-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose(true);
        }
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#101521]">
        {/* Top Bar: Step Switcher + Close */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800 sm:px-6">
          <div className="flex items-center gap-2">
            <Headphones className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <span className="text-xs font-bold text-slate-900 dark:text-white">
              Welcome Tour
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {activeStep.stepNumber} / {WELCOME_TOUR_STEPS.length}
            </span>
          </div>

          {/* Interactive Step Tabs */}
          <div
            role="tablist"
            aria-label="Welcome tour steps"
            className="hidden items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-[#0B0F18] sm:flex"
          >
            {WELCOME_TOUR_STEPS.map((step, idx) => {
              const active = idx === stepIndex;
              const shortLabel =
                idx === 0 ? 'Ambedkar Library' : idx === 1 ? 'Books & Structures' : 'Manual Audio';
              return (
                <button
                  key={step.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStepIndex(idx)}
                  className={`min-h-[36px] whitespace-nowrap shrink-0 rounded-lg px-3 text-xs font-semibold transition duration-150 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-950 shadow-sm dark:bg-[#2563EB] dark:text-white'
                      : 'text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {idx + 1}. {shortLabel}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onClose(true)}
            aria-label="Close welcome tour"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-500 transition duration-150 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-5 sm:p-7">
          <div className="grid gap-6 md:grid-cols-12 md:items-center">
            {/* Cover Column with Dr. B. R. Ambedkar Editorial Art */}
            <div className="flex flex-col items-center gap-3 md:col-span-5">
              <TourCoverArtwork step={activeStep} />

              {/* Secondary Mini-Strip showing Ambedkar Collection Continuity */}
              <div className="flex w-full max-w-[260px] items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-2 dark:border-slate-800 dark:bg-[#0B0F18]">
                <div className="h-10 w-8 shrink-0 overflow-hidden rounded-lg bg-[#0F1E4A]">
                  {!secondaryCoverFailed ? (
                    <img
                      src={
                        activeStep.id === 'ambedkar-legacy'
                          ? AMBEDKAR_AUDIO_COVER
                          : AMBEDKAR_HISTORY_COVER
                      }
                      alt="Dr. B. R. Ambedkar companion edition"
                      referrerPolicy="no-referrer"
                      onError={() => setSecondaryCoverFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-amber-300">
                      <BookOpen className="h-3.5 w-3.5" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-bold text-slate-900 dark:text-white">
                    Dr. B. R. Ambedkar Collection
                  </p>
                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                    Text · Audio · Multi-Language Editions
                  </p>
                </div>
              </div>
            </div>

            {/* Guide Content Column */}
            <div className="min-w-0 space-y-4 md:col-span-7">
              <div>
                <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  {activeStep.kicker}
                </p>
                <h2
                  id="welcome-tour-title"
                  className="mt-1 font-display text-xl font-bold leading-snug tracking-tight text-slate-950 dark:text-white sm:text-2xl"
                >
                  {activeStep.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {activeStep.summary}
                </p>
              </div>

              {/* Clean Numbered Steps (No Pill Clutter, No Border-l-4 Stripes) */}
              <ol className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0B0F18]">
                {activeStep.highlights.map((item) => (
                  <li key={item.indexLabel} className="flex items-start gap-3.5 p-3.5">
                    <span className="mt-0.5 font-mono text-xs font-bold tabular-nums text-blue-600 dark:text-blue-400">
                      {item.indexLabel}.
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-950 dark:text-white">
                        {item.heading}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {item.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>

              {/* Direct Interactive Try-It Action */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onTriggerAction(activeStep.actionKind)}
                  className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 transition duration-150 hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25 cursor-pointer"
                >
                  {renderActionIcon(activeStep.actionKind)}
                  {activeStep.actionLabel}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/80 px-5 py-3.5 dark:border-slate-800 dark:bg-[#0B0F18] sm:px-6">
          <button
            type="button"
            onClick={() => onClose(true)}
            className="min-h-[44px] whitespace-nowrap px-2 text-xs font-semibold text-slate-500 transition duration-150 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            Skip Tour
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => getPrevTourStepIndex(prev))}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition duration-150 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#121620] dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                Back
              </button>
            )}

            {!isLast ? (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => getNextTourStepIndex(prev))}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-[#0C1018] px-5 py-2 text-xs font-bold text-white transition duration-150 hover:bg-[#1E293B] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] cursor-pointer"
              >
                Next Step
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onClose(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-[#2563EB] px-5 py-2 text-xs font-bold text-white transition duration-150 hover:bg-[#1D4ED8] cursor-pointer"
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                Finish Tour
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
