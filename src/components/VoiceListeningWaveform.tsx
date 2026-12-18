import { Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { computeWaveformBarScales } from '../utils/assistantStream';

interface VoiceListeningWaveformProps {
  /** Whether live listening or audio activity is currently running */
  active: boolean;
  /** True while uploaded/recorded audio is being transcribed */
  transcribing?: boolean;
  /** Live normalized microphone/audio RMS level in [0..1] */
  audioLevel?: number;
  /** Interim live speech transcript text if available */
  interimText?: string;
  /** Visual layout variant */
  variant?: 'popup' | 'compact' | 'live-stage';
  /** Optional handler to stop listening immediately */
  onStop?: () => void;
}

const BAR_COLORS = [
  'from-blue-600 to-sky-400',
  'from-blue-500 to-cyan-400',
  'from-indigo-500 to-sky-300',
  'from-blue-500 to-cyan-300',
  'from-sky-400 to-blue-500',
  'from-blue-500 to-cyan-300',
  'from-indigo-500 to-sky-300',
  'from-blue-500 to-cyan-400',
  'from-blue-600 to-sky-400',
  'from-indigo-500 to-sky-300',
  'from-blue-600 to-sky-400',
];

/**
 * Gemini-inspired live sound input waveform & concentric pulse ring visualizer.
 * Animates strictly via compositor-only transforms (scaleY / scale / opacity).
 */
export function VoiceListeningWaveform({
  active,
  transcribing = false,
  audioLevel = 0,
  interimText,
  variant = 'popup',
  onStop,
}: VoiceListeningWaveformProps) {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (!active && !transcribing) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(64, now - lastTs);
      lastTs = now;
      // Advance smooth harmonic wave phase at ~60fps via rAF, throttled to subtle increments
      setPhase((prev) => (prev + dt * 0.0068) % (Math.PI * 200));
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [active, transcribing]);

  if (!active && !transcribing) return null;

  const barCount = variant === 'live-stage' ? 11 : 9;
  // Blend real microphone level with a gentle organic floor when Web Speech API owns the mic stream
  const effectiveLevel = transcribing
    ? 0.25
    : audioLevel > 0.02
      ? audioLevel
      : 0.42 + 0.22 * Math.sin(phase * 0.9);
  const scales = computeWaveformBarScales(effectiveLevel, phase, barCount);

  if (variant === 'live-stage') {
    return (
      <div
        data-testid="live-stage-waveform"
        aria-hidden="true"
        className="mt-3 flex h-8 items-center justify-center gap-1.5"
      >
        {scales.map((scale, idx) => (
          <span
            key={idx}
            className={`h-7 w-1 rounded-full bg-gradient-to-t ${BAR_COLORS[idx % BAR_COLORS.length]} transition-transform duration-75`}
            style={{ transform: `scaleY(${scale})` }}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      data-testid={variant === 'popup' ? 'popup-listening-visualizer' : 'chat-listening-visualizer'}
      role="status"
      aria-live="polite"
      className={`relative overflow-hidden rounded-2xl border border-blue-500/30 bg-gradient-to-r from-[#0B1224] via-[#101F42] to-[#13295C] text-white shadow-md shadow-blue-950/20 ${
        variant === 'compact' ? 'px-3 py-2' : 'px-3.5 py-3'
      }`}
    >
      {/* Subtle atmospheric bottom cobalt aurora glow */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-10 opacity-75"
        style={{
          background:
            'radial-gradient(ellipse 80% 100% at 50% 100%, rgba(56, 189, 248, 0.35), rgba(37, 99, 235, 0) 75%)',
        }}
      />

      <div className="relative z-10 flex items-center justify-between gap-3">
        {/* Left: Concentric Gemini Pulse Beacon */}
        <div className="flex min-w-0 items-center gap-3">
          <div
            data-testid="voice-pulse-rings"
            aria-hidden="true"
            className="relative flex h-9 w-9 shrink-0 items-center justify-center"
          >
            <span className="voice-pulse-ring absolute inset-0 rounded-full border border-sky-300/60 bg-sky-400/15" />
            <span className="voice-pulse-ring voice-pulse-ring-delay-1 absolute inset-0 rounded-full border border-blue-400/50 bg-blue-500/10" />
            <span
              className="relative h-4 w-4 rounded-full shadow-[0_0_16px_rgba(56,189,248,0.85)]"
              style={{
                background:
                  'radial-gradient(circle at 32% 30%, #BAE6FD 0%, #38BDF8 45%, #2563EB 100%)',
                transform: `scale(${1 + Math.min(0.24, effectiveLevel * 0.25)})`,
              }}
            />
          </div>

          {/* Center: Live Harmonic Sound Waveform + Live Speech Caption */}
          <div className="min-w-0">
            <div
              data-testid="voice-waveform-bars"
              aria-hidden="true"
              className="flex h-6 items-center gap-1"
            >
              {scales.map((scale, idx) => (
                <span
                  key={idx}
                  className={`h-5 w-[3px] rounded-full bg-gradient-to-t ${BAR_COLORS[idx % BAR_COLORS.length]} transition-transform duration-75`}
                  style={{ transform: `scaleY(${scale})` }}
                />
              ))}
            </div>
            <p className="mt-1 truncate text-[11px] font-medium text-sky-100/90">
              {transcribing
                ? 'Transcribing your voice…'
                : interimText
                  ? `“${interimText}”`
                  : 'Listening… speak your question'}
            </p>
          </div>
        </div>

        {/* Right: Tactile Stop Control */}
        {onStop && active && (
          <button
            type="button"
            data-testid="popup-listening-stop-btn"
            onClick={onStop}
            aria-label="Stop listening"
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-2.5 text-[11px] font-semibold text-white transition hover:bg-white/20 cursor-pointer"
          >
            <Square className="h-3 w-3 fill-current text-sky-200" />
            <span>Stop</span>
          </button>
        )}
      </div>
    </div>
  );
}
