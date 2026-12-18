import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { HERO_STUDIO_IMAGE } from '../data/booksData';
import { createSeededSampleSpotlight } from '../data/spotlightSeedData';
import { resolveBackendUrl } from '../lib/nativeApiBridge';
import type { DailySpotlightRecord, SpotlightFrameRecord } from '../types/backend';

interface SpotlightReelModalProps {
  isOpen: boolean;
  spotlight: DailySpotlightRecord | null;
  onClose: () => void;
  onOpenReader?: (bookId: string, chapterId: string, clauseId?: string) => void;
}

const FRAME_LABELS: Record<SpotlightFrameRecord['frameType'], string> = {
  overview: 'Opening Spotlight',
  video: 'Spotlight Video',
  long_definition: 'Deep Meaning & Definition',
  actual_article: 'Actual Article Text',
  current_situation: 'Current Situation & Action',
  custom: 'Editorial Frame',
};

export function SpotlightReelModal({
  isOpen,
  spotlight,
  onClose,
  onOpenReader,
}: SpotlightReelModalProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});

  const [activeIndex, setActiveIndex] = useState(0);
  const [playingAudioFrameId, setPlayingAudioFrameId] = useState<string | null>(null);

  const effectiveSpotlight =
    spotlight && Array.isArray(spotlight.frames) && spotlight.frames.length > 0
      ? spotlight
      : createSeededSampleSpotlight();
  const frames = effectiveSpotlight.frames;

  const stopActiveAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speech synthesis errors
      }
    }
    setPlayingAudioFrameId(null);
  }, []);

  const pauseAllVideosExcept = useCallback((keepFrameId?: string) => {
    Object.entries(videoRefs.current).forEach(([id, el]) => {
      if (el && id !== keepFrameId && !el.paused) {
        el.pause();
      }
    });
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopActiveAudio();
      pauseAllVideosExcept(undefined);
      setActiveIndex(0);
      return;
    }
    if (scrollerRef.current) {
      scrollerRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
    setActiveIndex(0);
  }, [isOpen, effectiveSpotlight.id, pauseAllVideosExcept, stopActiveAudio]);

  const scrollToFrame = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(frames.length - 1, nextIdx));
      const container = scrollerRef.current;
      if (!container) return;
      const height = container.clientHeight || window.innerHeight;
      container.scrollTo({ top: clamped * height, behavior: 'smooth' });
      setActiveIndex(clamped);
    },
    [frames.length]
  );

  // Keyboard shortcuts: ArrowDown / ArrowUp / Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        scrollToFrame(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        scrollToFrame(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, isOpen, onClose, scrollToFrame]);

  // Pause non-visible frame videos when scrolling
  useEffect(() => {
    const activeFrame = frames[activeIndex];
    pauseAllVideosExcept(activeFrame?.id);
  }, [activeIndex, frames, pauseAllVideosExcept]);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || frames.length === 0) return;
    const height = el.clientHeight || 1;
    const idx = Math.round(el.scrollTop / height);
    const clamped = Math.max(0, Math.min(frames.length - 1, idx));
    if (clamped !== activeIndex) {
      setActiveIndex(clamped);
    }
  };

  const speakFrameFallback = (frame: SpotlightFrameRecord) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setPlayingAudioFrameId(null);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const spoken = [frame.title, frame.currentContext, frame.bodyText]
        .filter(Boolean)
        .join('. ');
      if (!spoken.trim()) {
        setPlayingAudioFrameId(null);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.lang = 'en-IN';
      utterance.rate = 0.98;
      utterance.onend = () => setPlayingAudioFrameId(null);
      utterance.onerror = () => setPlayingAudioFrameId(null);
      setPlayingAudioFrameId(frame.id);
      window.speechSynthesis.speak(utterance);
    } catch {
      setPlayingAudioFrameId(null);
    }
  };

  const toggleFrameAudio = (frame: SpotlightFrameRecord) => {
    const audio = audioRef.current;

    if (playingAudioFrameId === frame.id) {
      stopActiveAudio();
      return;
    }

    stopActiveAudio();
    pauseAllVideosExcept(undefined);

    if (!frame.audioUrl || !audio) {
      speakFrameFallback(frame);
      return;
    }

    const resolvedUrl = resolveBackendUrl(frame.audioUrl);
    if (audio.src !== new URL(resolvedUrl, window.location.origin).href) {
      audio.src = resolvedUrl;
    }
    void audio
      .play()
      .then(() => {
        setPlayingAudioFrameId(frame.id);
      })
      .catch(() => {
        speakFrameFallback(frame);
      });
  };

  if (!isOpen) return null;

  const activeSpotlight = effectiveSpotlight;
  const currentFrame = frames[activeIndex] ?? frames[0];
  const nextFrame = frames[activeIndex + 1];
  const hasNext = activeIndex < frames.length - 1;
  const hasPrev = activeIndex > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${activeSpotlight.title} — Full-Screen Spotlight`}
      className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden bg-[#070B14] text-white"
    >
      <audio
        ref={audioRef}
        onEnded={() => setPlayingAudioFrameId(null)}
        onPause={() => setPlayingAudioFrameId(null)}
        className="hidden"
      />

      {/* Persistent Top Floating Header */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 bg-gradient-to-b from-[#070B14]/95 via-[#070B14]/65 to-transparent px-4 pt-[calc(0.75rem+var(--safe-top))] pb-6 sm:px-6">
        <div className="pointer-events-auto mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-blue-300">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <span className="truncate">
                {activeSpotlight.articleNumber || 'Daily Spotlight'} · {activeSpotlight.spotlightDate}
              </span>
            </p>
            <h1 className="mt-0.5 truncate font-display text-sm font-bold text-white sm:text-base">
              {activeSpotlight.title}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <span className="font-mono text-xs font-bold tabular-nums text-slate-200">
              {String(activeIndex + 1).padStart(2, '0')} / {String(frames.length).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close full-screen spotlight"
              className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-white/20 bg-white/10 text-white backdrop-blur-md transition hover:bg-white/20 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Segmented Progress Bar */}
        <div className="pointer-events-auto mx-auto mt-3 flex max-w-3xl items-center gap-1.5">
          {frames.map((frame, idx) => (
            <button
              key={frame.id}
              type="button"
              onClick={() => scrollToFrame(idx)}
              aria-label={`Jump to frame ${idx + 1}: ${frame.title}`}
              className={`h-1.5 flex-1 rounded-full transition-all cursor-pointer ${
                idx <= activeIndex ? 'bg-blue-500' : 'bg-white/20 hover:bg-white/35'
              }`}
            />
          ))}
        </div>
      </header>

      {/* Vertical Snap-Scroll Frame Stack */}
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="h-[100dvh] w-full snap-y snap-mandatory overflow-y-auto scroll-smooth"
      >
        {frames.map((frame, idx) => {
          const isAudioActive = playingAudioFrameId === frame.id;
          const isVideoFrame = frame.frameType === 'video' || (frame.mediaUrl && frame.mediaMimeType?.startsWith('video/'));

          return (
            <section
              key={frame.id}
              aria-label={`Frame ${idx + 1}: ${frame.title}`}
              className="relative flex h-[100dvh] w-full shrink-0 snap-start snap-always flex-col justify-between overflow-hidden px-4 pt-24 pb-24 sm:px-8"
            >
              {/* Atmospheric Backdrop for Non-Video Frames */}
              {!isVideoFrame && (
                <>
                  <img
                    src={activeSpotlight.coverImageUrl || HERO_STUDIO_IMAGE}
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#070B14]/85 via-[#0B1222]/90 to-[#070B14]" />
                </>
              )}

              {/* Video Frame Full-Bleed / Centered Stage */}
              {frame.frameType === 'video' ? (
                <div className="relative z-10 mx-auto flex h-full w-full max-w-3xl flex-col justify-between gap-3">
                  <div>
                    <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-amber-300">
                      {frame.kicker || FRAME_LABELS[frame.frameType]}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-bold leading-snug text-white sm:text-2xl">
                      {frame.title}
                    </h2>
                  </div>

                  <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-3xl border border-white/15 bg-black/90 shadow-2xl">
                    {frame.mediaUrl ? (
                      <video
                        ref={(el) => {
                          videoRefs.current[frame.id] = el;
                        }}
                        src={frame.mediaUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="h-full max-h-[60dvh] w-full object-contain"
                      />
                    ) : (
                      <div className="p-6 text-center text-sm text-slate-300">
                        No video uploaded for this frame yet. Upload MP4 or WebM inside Backend CMS &rarr; Daily Spotlight.
                      </div>
                    )}
                  </div>

                  {frame.bodyText && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-slate-300 sm:text-sm">
                      {frame.bodyText}
                    </p>
                  )}
                </div>
              ) : frame.frameType === 'overview' ? (
                /* Opening Hero Spotlight Frame */
                <div className="relative z-10 mx-auto flex h-full w-full max-w-3xl flex-col justify-end pb-4">
                  <div className="max-w-2xl space-y-4">
                    <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-blue-300">
                      {frame.kicker || FRAME_LABELS[frame.frameType]}
                    </p>
                    <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-5xl">
                      {frame.title}
                    </h2>
                    <p className="text-sm leading-relaxed text-slate-200 sm:text-base">
                      {frame.bodyText}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      {frame.audioUrl && (
                        <button
                          type="button"
                          onClick={() => toggleFrameAudio(frame)}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-[#2563EB] px-5 text-xs font-bold text-white shadow-lg shadow-blue-600/35 transition hover:bg-[#1D4ED8] cursor-pointer"
                        >
                          {isAudioActive ? (
                            <>
                              <Pause className="h-4 w-4" />
                              Pause Audio
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-4 w-4" />
                              Listen Intro Audio
                            </>
                          )}
                        </button>
                      )}
                      {onOpenReader && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenReader(
                              activeSpotlight.bookId,
                              activeSpotlight.chapterId,
                              activeSpotlight.clauseId
                            );
                          }}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/20 cursor-pointer"
                        >
                          <BookOpen className="h-4 w-4" />
                          Open Full Book
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : frame.frameType === 'current_situation' ? (
                /* Current Situation & 4-Step Civic Action Frame */
                <div className="relative z-10 mx-auto flex h-full w-full max-w-3xl flex-col justify-center">
                  <div className="rounded-3xl border border-white/15 bg-[#0D1424]/92 p-5 shadow-2xl backdrop-blur-md sm:p-7">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-300">
                          {frame.kicker || FRAME_LABELS[frame.frameType]}
                        </p>
                        <h2 className="mt-1 font-display text-xl font-bold text-white sm:text-2xl">
                          {frame.title}
                        </h2>
                      </div>
                      {frame.audioUrl && (
                        <button
                          type="button"
                          onClick={() => toggleFrameAudio(frame)}
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-bold text-white hover:bg-blue-500 cursor-pointer"
                        >
                          {isAudioActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                          {isAudioActive ? 'Pause' : 'Audio'}
                        </button>
                      )}
                    </div>

                    <div className="mt-4 max-h-[54dvh] space-y-3 overflow-y-auto overscroll-contain pr-1.5">
                      {frame.currentContext && (
                        <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4">
                          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300">
                            In the Current Situation
                          </p>
                          <p className="mt-1.5 text-sm leading-relaxed text-slate-100">
                            {frame.currentContext}
                          </p>
                        </div>
                      )}

                      <div className="grid gap-3 sm:grid-cols-3">
                        {frame.actionDoNow && (
                          <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-blue-300">
                              What We Have To Do
                            </p>
                            <p className="mt-1.5 text-xs leading-relaxed text-slate-200 sm:text-sm">
                              {frame.actionDoNow}
                            </p>
                          </div>
                        )}
                        {frame.actionCanDo && (
                          <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-300">
                              What We Can Do
                            </p>
                            <p className="mt-1.5 text-xs leading-relaxed text-slate-200 sm:text-sm">
                              {frame.actionCanDo}
                            </p>
                          </div>
                        )}
                        {frame.actionWillDo && (
                          <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-purple-300">
                              What We Will Do
                            </p>
                            <p className="mt-1.5 text-xs leading-relaxed text-slate-200 sm:text-sm">
                              {frame.actionWillDo}
                            </p>
                          </div>
                        )}
                      </div>

                      {frame.bodyText && (
                        <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
                          {frame.bodyText}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                /* Long Definition, Actual Article, or Custom Text Frame */
                <div className="relative z-10 mx-auto flex h-full w-full max-w-3xl flex-col justify-center">
                  <div className="rounded-3xl border border-white/15 bg-[#0D1424]/92 p-5 shadow-2xl backdrop-blur-md sm:p-8">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-blue-300">
                          {frame.kicker || FRAME_LABELS[frame.frameType]}
                        </p>
                        <h2 className="mt-1 font-display text-xl font-bold leading-snug text-white sm:text-3xl">
                          {frame.title}
                        </h2>
                      </div>
                      {frame.audioUrl && (
                        <button
                          type="button"
                          onClick={() => toggleFrameAudio(frame)}
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-bold text-white hover:bg-blue-500 cursor-pointer"
                        >
                          {isAudioActive ? (
                            <>
                              <Pause className="h-3.5 w-3.5" />
                              Pause Audio
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3.5 w-3.5" />
                              Listen Audio
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {frame.mediaUrl && frame.mediaMimeType?.startsWith('image/') && (
                      <img
                        src={frame.mediaUrl}
                        alt={frame.title}
                        className="mt-4 max-h-48 w-full rounded-2xl object-cover"
                      />
                    )}

                    <div
                      className={`mt-4 max-h-[52dvh] space-y-3 overflow-y-auto overscroll-contain pr-2 ${
                        frame.frameType === 'actual_article'
                          ? 'rounded-2xl border border-amber-300/25 bg-amber-500/5 p-4 sm:p-5'
                          : ''
                      }`}
                    >
                      {frame.bodyText
                        .split(/\n{2,}/)
                        .filter(Boolean)
                        .map((paragraph, pIdx) => (
                          <p
                            key={pIdx}
                            className={
                              frame.frameType === 'actual_article' && pIdx === 0
                                ? 'font-display text-lg font-semibold leading-relaxed text-amber-100 sm:text-xl'
                                : 'text-sm leading-relaxed text-slate-200 sm:text-base'
                            }
                          >
                            {paragraph}
                          </p>
                        ))}
                    </div>
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Persistent Bottom Navigation Footer */}
      <footer className="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-[#070B14]/95 via-[#070B14]/75 to-transparent px-4 pt-6 pb-[calc(1rem+var(--safe-bottom))] sm:px-6">
        <div className="pointer-events-auto mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-400">
              {currentFrame ? FRAME_LABELS[currentFrame.frameType] : 'Spotlight'}
            </p>
            <p className="truncate text-xs font-semibold text-slate-200">
              {hasNext
                ? `Scroll up · Next: ${FRAME_LABELS[nextFrame.frameType]}`
                : 'End of Today’s Spotlight'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={() => scrollToFrame(activeIndex - 1)}
              aria-label="Previous spotlight frame"
              className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-white/20 bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-35 cursor-pointer"
            >
              <ChevronUp className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => (hasNext ? scrollToFrame(activeIndex + 1) : onClose())}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl bg-white px-4 text-xs font-bold text-slate-950 transition hover:bg-blue-50 cursor-pointer"
            >
              <span>{hasNext ? 'Next Frame' : 'Done Reading'}</span>
              {hasNext && <ChevronDown className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
