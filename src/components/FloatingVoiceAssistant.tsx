import {
  AlertCircle,
  ArrowUp,
  AudioWaveform,
  BookOpen,
  Check,
  ChevronRight,
  Compass,
  Copy,
  FileAudio,
  Gavel,
  Headphones,
  Library,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Sparkles,
  Square,
  SquarePen,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVoiceSearch } from '../hooks/useVoiceSearch';
import { getNativeApiBaseUrl } from '../lib/nativeApiBridge';
import type { StudyPlanRecord } from '../types/backend';
import type { AppTab, LanguageCode, LawBook } from '../types/library';
import { searchAppCatalog, type VoiceSearchResultItem } from '../utils/appVoiceSearch';
import {
  buildFollowUpSuggestions,
  computeCharTypewriterDelayMs,
  computeNextCharStep,
  parseInlineBoldSegments,
  stripMarkdownForSpeech,
} from '../utils/assistantStream';
import { VoiceListeningWaveform } from './VoiceListeningWaveform';
import {
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  base64ToInt16Pcm,
  buildGeminiLiveWebSocketUrl,
  computeNextPlaybackStartTime,
  computeRmsLevel,
  downsampleFloat32To16k,
  float32ToInt16Pcm,
  int16PcmToBase64,
  int16PcmToFloat32,
  normalizeAudioMimeType,
} from '../utils/liveAudioPcm';
import { mapLanguageToSpeechLocale } from '../utils/speechDictation';

export type AssistantStage = 'closed' | 'popup' | 'fullscreen-chat' | 'fullscreen-live';
type LiveVoiceEngine = 'openrouter' | 'gemini';

interface FloatingVoiceAssistantProps {
  activeTab: AppTab;
  hasActiveAudio: boolean;
  isChromeHidden: boolean;
  studyTopic?: string;
  language?: LanguageCode;
  books?: LawBook[];
  plans?: StudyPlanRecord[];
  onStageChange?: (stage: AssistantStage) => void;
  onOpenReader?: (bookId: string, chapterId: string, clauseId?: string) => void;
  onPlayChapterAudio?: (bookId: string, chapterId: string, startClauseIndex?: number) => void;
  onOpenOttEdition?: (masterBookId?: string, editionId?: string) => void;
  onOpenPlanSearch?: (query: string) => void;
}

interface OpenRouterModelOption {
  id: string;
  label: string;
  provider: string;
}

interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  displayedLength: number;
  model?: string;
  query?: string;
  results?: VoiceSearchResultItem[];
  source?: 'chat' | 'voice' | 'gemini-live';
}

const LIVE_VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'] as const;

const DEFAULT_OPENROUTER_MODELS: OpenRouterModelOption[] = [
  { id: 'openrouter/free', label: 'OpenRouter Auto (Free)', provider: 'OpenRouter' },
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini', provider: 'OpenAI' },
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash', provider: 'Google' },
  { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet', provider: 'Anthropic' },
];

const POPUP_STARTER_PROMPTS = [
  'What books are available in the library?',
  'Find Article 21 right to life & case laws',
  'Explain Kesavananda Bharati basic structure',
];

const FULLSCREEN_WELCOME_PROMPTS = [
  {
    title: 'Explore available books',
    prompt: 'What books are available in the library?',
  },
  {
    title: 'Find Article 21 & open it',
    prompt: 'Find Article 21 right to life and its landmark case laws',
  },
  {
    title: 'Dr. Ambedkar on Article 32',
    prompt: 'Summarize Dr. B. R. Ambedkar’s view on Article 32 constitutional remedies',
  },
  {
    title: 'Landmark Case Laws',
    prompt: 'Find Kesavananda Bharati and Maneka Gandhi case laws',
  },
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio file.'));
    reader.readAsDataURL(blob);
  });
}

function getResultKindIcon(kind: VoiceSearchResultItem['kind']) {
  if (kind === 'case_law') return Gavel;
  if (kind === 'plan') return Compass;
  if (kind === 'book' || kind === 'ott_book') return Library;
  return BookOpen;
}

function getResultKindLabel(kind: VoiceSearchResultItem['kind']): string {
  switch (kind) {
    case 'case_law':
      return 'Case Law';
    case 'plan':
      return 'Study Plan';
    case 'book':
    case 'ott_book':
      return 'Book';
    default:
      return 'Article / Section';
  }
}

/**
 * Renders formatted prose paragraphs, bullet items, and **bold** spans safely using React nodes.
 */
function FormattedAssistantText({
  text,
  isTyping,
}: {
  text: string;
  isTyping: boolean;
}) {
  const lines = text.split('\n');

  return (
    <div className="space-y-2 text-[15px] leading-relaxed text-slate-800 dark:text-slate-100">
      {lines.map((rawLine, lineIndex) => {
        const trimmed = rawLine.trim();
        const isLastLine = lineIndex === lines.length - 1;
        if (!trimmed) {
          return <div key={`sp-${lineIndex}`} className="h-1" />;
        }

        const isBullet = /^[-•*]\s+/.test(trimmed);
        const cleanLine = isBullet
          ? trimmed.replace(/^[-•*]\s+/, '')
          : trimmed.replace(/^#{1,6}\s+/, '');
        const isHeading = /^#{1,6}\s+/.test(trimmed);
        const segments = parseInlineBoldSegments(cleanLine, isTyping && isLastLine);

        const contentNodes = (
          <>
            {segments.map((seg, idx) =>
              seg.bold ? (
                <strong key={idx} className="font-semibold text-slate-950 dark:text-white">
                  {seg.text}
                </strong>
              ) : (
                <span key={idx}>{seg.text}</span>
              )
            )}
            {isTyping && isLastLine && (
              <span
                data-testid="typewriter-cursor"
                aria-hidden="true"
                className="typewriter-caret ml-0.5 inline-block h-[1.05em] w-[2px] rounded-full bg-[#2563EB] align-text-bottom dark:bg-sky-400"
              />
            )}
          </>
        );

        if (isBullet) {
          return (
            <div key={`ln-${lineIndex}`} className="flex items-start gap-2.5 pl-1">
              <span
                aria-hidden="true"
                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563EB] dark:bg-sky-400"
              />
              <p className="min-w-0 flex-1">{contentNodes}</p>
            </div>
          );
        }

        if (isHeading) {
          return (
            <p
              key={`ln-${lineIndex}`}
              className="pt-1 font-display text-base font-bold text-slate-950 dark:text-white"
            >
              {contentNodes}
            </p>
          );
        }

        return <p key={`ln-${lineIndex}`}>{contentNodes}</p>;
      })}
    </div>
  );
}

/**
 * Reusable Gemini-caliber luminous orb emblem used on the floating ball, header, and Live Voice stage.
 */
function LuminousOrbGraphic({
  size = 'md',
  active = false,
}: {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  active?: boolean;
}) {
  const iconSize =
    size === 'xs'
      ? 'h-3.5 w-3.5'
      : size === 'sm'
        ? 'h-4 w-4'
        : size === 'lg'
          ? 'h-12 w-12'
          : 'h-6 w-6';

  return (
    <span
      className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full"
      style={{
        background:
          active
            ? 'radial-gradient(circle at 30% 28%, #93C5FD 0%, #3B82F6 36%, #2563EB 64%, #1E1B4B 100%)'
            : 'radial-gradient(circle at 32% 26%, #60A5FA 0%, #2563EB 48%, #1E1B4B 100%)',
      }}
    >
      {/* Top specular highlight */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-1/4 left-1/4 h-1/2 w-1/2 rounded-full bg-white/35 blur-md"
      />
      {/* Lower aurora tint */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-1/4 right-1/4 h-1/2 w-1/2 rounded-full bg-cyan-300/35 blur-md"
      />
      <Sparkles className={`relative z-10 text-white drop-shadow-sm ${iconSize}`} />
    </span>
  );
}

export function FloatingVoiceAssistant({
  activeTab,
  hasActiveAudio,
  isChromeHidden,
  studyTopic,
  language = 'en',
  books = [],
  plans = [],
  onStageChange,
  onOpenReader,
  onPlayChapterAudio,
  onOpenOttEdition,
  onOpenPlanSearch,
}: FloatingVoiceAssistantProps) {
  const [stage, setStage] = useState<AssistantStage>('closed');

  // Server capabilities & models
  const [openRouterConfigured, setOpenRouterConfigured] = useState<boolean | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [openRouterModels, setOpenRouterModels] = useState<OpenRouterModelOption[]>(
    DEFAULT_OPENROUTER_MODELS
  );
  const [selectedModel, setSelectedModel] = useState<string>('openrouter/free');

  // Shared conversation state (synced seamlessly across Pop-Up, Full-Screen Chat & Live Voice!)
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [popupInput, setPopupInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isTranscribingFile, setIsTranscribingFile] = useState(false);

  // Live Voice state
  const [liveEngine, setLiveEngine] = useState<LiveVoiceEngine>('openrouter');
  const [liveVoice, setLiveVoice] = useState<(typeof LIVE_VOICES)[number]>('Zephyr');
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [isLiveMuted, setIsLiveMuted] = useState(false);
  const [isModelSpeaking, setIsModelSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [autoSpeakLive, setAutoSpeakLive] = useState(true);
  const [liveResults, setLiveResults] = useState<VoiceSearchResultItem[]>([]);
  const [liveQuickInput, setLiveQuickInput] = useState('');

  // Refs for audio, WebSockets, scroll, stage transitions, and deduplication
  const stageRef = useRef<AssistantStage>('closed');
  const prevStageRef = useRef<AssistantStage>('closed');
  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorNodeRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const isMutedRef = useRef<boolean>(false);
  const isConnectedRef = useRef<boolean>(false);
  const lastSpokenQueryRef = useRef<string>('');
  const messagesRef = useRef<AssistantMessage[]>([]);
  messagesRef.current = messages;
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  const updateStage = useCallback(
    (next: AssistantStage) => {
      stageRef.current = next;
      setStage(next);
      onStageChange?.(next);
    },
    [onStageChange]
  );

  // Fetch server AI capabilities once when the assistant is opened for the first time
  useEffect(() => {
    if (stage === 'closed' || openRouterConfigured !== null) return;
    let cancelled = false;

    void fetch('/api/openrouter/status')
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          configured?: boolean;
          openRouterConfigured?: boolean;
          geminiConfigured?: boolean;
          defaultModel?: string;
          availableModels?: OpenRouterModelOption[];
        };
      })
      .then((data) => {
        if (cancelled || !data) return;
        const orReady = Boolean(data.openRouterConfigured ?? data.configured);
        const gemReady = Boolean(data.geminiConfigured);
        setOpenRouterConfigured(orReady);
        setGeminiConfigured(gemReady);
        if (!orReady && gemReady) {
          setLiveEngine('gemini');
        }
        if (Array.isArray(data.availableModels) && data.availableModels.length > 0) {
          setOpenRouterModels(data.availableModels);
        }
        if (typeof data.defaultModel === 'string' && data.defaultModel.trim().length > 0) {
          setSelectedModel(data.defaultModel);
        }
      })
      .catch(() => {
        if (!cancelled) setOpenRouterConfigured(false);
      });

    return () => {
      cancelled = true;
    };
  }, [stage, openRouterConfigured]);

  // Character-by-character typewriter animation loop with natural punctuation cadence
  const hasTypingMessage = useMemo(
    () => messages.some((m) => m.role === 'assistant' && m.displayedLength < m.content.length),
    [messages]
  );

  useEffect(() => {
    if (!hasTypingMessage) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.role === 'assistant' && msg.displayedLength < msg.content.length
            ? { ...msg, displayedLength: msg.content.length }
            : msg
        )
      );
      return;
    }

    let timeoutId: number | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const current = messagesRef.current;
      let nextDelay = 16;
      let stillTyping = false;

      for (const msg of current) {
        if (msg.role === 'assistant' && msg.displayedLength < msg.content.length) {
          const nextLen = computeNextCharStep(msg.displayedLength, msg.content);
          const justTypedChar = msg.content[Math.max(0, nextLen - 1)] ?? '';
          nextDelay = computeCharTypewriterDelayMs(justTypedChar, msg.content.length);
          if (nextLen < msg.content.length) {
            stillTyping = true;
          }
        }
      }

      setMessages((prev) => {
        let changed = false;
        const next = prev.map((msg) => {
          if (msg.role === 'assistant' && msg.displayedLength < msg.content.length) {
            changed = true;
            return {
              ...msg,
              displayedLength: computeNextCharStep(msg.displayedLength, msg.content),
            };
          }
          return msg;
        });
        return changed ? next : prev;
      });

      if (!cancelled && stillTyping) {
        timeoutId = window.setTimeout(tick, nextDelay);
      }
    };

    timeoutId = window.setTimeout(tick, 14);
    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, [hasTypingMessage]);

  const handleCompleteTypingNow = useCallback((messageId: string) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId ? { ...msg, displayedLength: msg.content.length } : msg
      )
    );
  }, []);

  // Keep full-screen chat scrolled cleanly to the newest auto-typing content
  useEffect(() => {
    if (stage !== 'fullscreen-chat') return;
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [stage, messages, isSending]);

  // Escape key closes Pop-Up or Full-Screen modes cleanly
  useEffect(() => {
    if (stage === 'closed') return;
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        updateStage('closed');
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [stage, updateStage]);

  // Speech synthesis helpers
  const stopSpeechSynthesis = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    setIsModelSpeaking(false);
    setSpeakingMessageId(null);
  }, []);

  const speakTextAloud = useCallback(
    (text: string, messageId?: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const clean = stripMarkdownForSpeech(text);
      if (!clean) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.lang = mapLanguageToSpeechLocale(language);
        utterance.rate = 1.03;
        utterance.onstart = () => {
          setIsModelSpeaking(true);
          if (messageId) setSpeakingMessageId(messageId);
        };
        utterance.onend = () => {
          setIsModelSpeaking(false);
          setSpeakingMessageId(null);
        };
        utterance.onerror = () => {
          setIsModelSpeaking(false);
          setSpeakingMessageId(null);
        };
        window.speechSynthesis.speak(utterance);
      } catch {
        setIsModelSpeaking(false);
        setSpeakingMessageId(null);
      }
    },
    [language]
  );

  // Stop Gemini Live PCM audio playback
  const stopAllLiveAudioOutput = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore
      }
    });
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setIsModelSpeaking(false);
  }, []);

  // Core smart assistant query engine (searches real in-app catalog + calls OpenRouter with grounded context)
  const submitSmartQuery = useCallback(
    async (
      rawQuery: string,
      options?: {
        targetStage?: 'fullscreen-chat' | 'fullscreen-live';
        speakReply?: boolean;
      }
    ) => {
      const cleanQuery = rawQuery.trim();
      if (!cleanQuery || isSending) return;

      stopSpeechSynthesis();
      setAssistantError(null);
      setLiveError(null);

      if (options?.targetStage) {
        updateStage(options.targetStage);
      }

      const instantLocalHits = searchAppCatalog(cleanQuery, {
        books,
        plans,
        language,
        limit: 6,
      });

      if (instantLocalHits.length > 0) {
        setLiveResults(instantLocalHits);
      }

      const userMsg: AssistantMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: cleanQuery,
        displayedLength: cleanQuery.length,
        source: options?.targetStage === 'fullscreen-live' ? 'voice' : 'chat',
      };

      const historyPayload = messagesRef.current.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg]);
      setPopupInput('');
      setChatInput('');
      setIsSending(true);

      try {
        const response = await fetch('/api/openrouter/voice-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: cleanQuery,
            model: selectedModel,
            history: historyPayload,
          }),
        });

        const data = (await response.json()) as {
          reply?: string;
          model?: string;
          results?: VoiceSearchResultItem[];
          error?: string;
          configured?: boolean;
        };

        if (data.configured === false) {
          setOpenRouterConfigured(false);
        }

        const mergedResults =
          Array.isArray(data.results) && data.results.length > 0
            ? data.results
            : instantLocalHits;

        if (mergedResults.length > 0) {
          setLiveResults(mergedResults);
        }

        if (!response.ok || !data.reply) {
          throw new Error(data.error || `Assistant request failed (HTTP ${response.status}).`);
        }

        setOpenRouterConfigured(true);
        const assistantId = `assistant-${Date.now()}`;
        const replyText = data.reply.trim();

        const assistantMsg: AssistantMessage = {
          id: assistantId,
          role: 'assistant',
          content: replyText,
          displayedLength: 0, // Triggers smooth real-time auto-typing!
          model: data.model ?? selectedModel,
          query: cleanQuery,
          results: mergedResults,
          source: options?.targetStage === 'fullscreen-live' ? 'voice' : 'chat',
        };

        setMessages((prev) => [...prev, assistantMsg]);

        if (options?.speakReply) {
          speakTextAloud(replyText, assistantId);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to reach the assistant right now.';
        setAssistantError(msg);
        setLiveError(msg);
      } finally {
        setIsSending(false);
      }
    },
    [books, isSending, language, plans, selectedModel, speakTextAloud, stopSpeechSynthesis, updateStage]
  );

  // Speech-to-Text hook for OpenRouter Live Voice & Dictation
  const voiceStt = useVoiceSearch({
    language,
    onTranscript: (spoken, isFinal) => {
      const currentStage = stageRef.current;
      if (currentStage === 'fullscreen-live') {
        if (isFinal && spoken.trim() && spoken.trim() !== lastSpokenQueryRef.current) {
          lastSpokenQueryRef.current = spoken.trim();
          window.setTimeout(() => {
            lastSpokenQueryRef.current = '';
          }, 1200);
          void submitSmartQuery(spoken.trim(), {
            targetStage: 'fullscreen-live',
            speakReply: autoSpeakLive,
          });
        }
      } else if (currentStage === 'popup') {
        setPopupInput(spoken);
        if (isFinal && spoken.trim() && spoken.trim() !== lastSpokenQueryRef.current) {
          lastSpokenQueryRef.current = spoken.trim();
          window.setTimeout(() => {
            lastSpokenQueryRef.current = '';
          }, 1200);
          void submitSmartQuery(spoken.trim(), {
            targetStage: 'fullscreen-chat',
            speakReply: false,
          });
        }
      } else if (currentStage === 'fullscreen-chat') {
        setChatInput(spoken);
        if (isFinal && spoken.trim() && spoken.trim() !== lastSpokenQueryRef.current) {
          lastSpokenQueryRef.current = spoken.trim();
          window.setTimeout(() => {
            lastSpokenQueryRef.current = '';
          }, 1200);
          void submitSmartQuery(spoken.trim(), {
            targetStage: 'fullscreen-chat',
            speakReply: false,
          });
        }
      }
    },
  });

  // Clean up live audio/WebSocket hardware
  const stopLiveSession = useCallback(() => {
    isConnectedRef.current = false;
    voiceStt.cancel();
    stopSpeechSynthesis();

    if (processorNodeRef.current) {
      try {
        processorNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorNodeRef.current.onaudioprocess = null;
      processorNodeRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }

    stopAllLiveAudioOutput();

    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    setMicLevel(0);
    setLiveStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
  }, [stopAllLiveAudioOutput, stopSpeechSynthesis, voiceStt.cancel]);

  // Shut down live hardware ONLY when actually leaving fullscreen-live (never interrupts a fresh start!)
  useEffect(() => {
    if (prevStageRef.current === 'fullscreen-live' && stage !== 'fullscreen-live') {
      stopLiveSession();
    }
    prevStageRef.current = stage;
  }, [stage, stopLiveSession]);

  useEffect(() => {
    return () => {
      stopLiveSession();
    };
  }, [stopLiveSession]);

  // Append streamed Gemini Live transcript chunks directly into shared conversation
  const appendGeminiLiveChunk = useCallback((role: 'user' | 'assistant', chunk: string) => {
    if (!chunk) return;
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role && last.source === 'gemini-live') {
        const nextText = `${last.content}${chunk}`;
        return [
          ...prev.slice(0, -1),
          {
            ...last,
            content: nextText,
            displayedLength: role === 'user' ? nextText.length : last.displayedLength,
          },
        ];
      }
      const startText = chunk.trimStart();
      return [
        ...prev,
        {
          id: `live-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role,
          content: startText,
          displayedLength: role === 'user' ? startText.length : 0,
          source: 'gemini-live',
          model: role === 'assistant' ? 'Gemini Live' : undefined,
        },
      ];
    });
  }, []);

  const scheduleLivePcmPlayback = useCallback((base64Pcm: string) => {
    const outputCtx = outputAudioCtxRef.current;
    if (!outputCtx) return;

    const pcm = base64ToInt16Pcm(base64Pcm);
    if (pcm.length === 0) return;

    const float32 = int16PcmToFloat32(pcm);
    const audioBuffer = outputCtx.createBuffer(1, float32.length, LIVE_OUTPUT_SAMPLE_RATE);
    audioBuffer.copyToChannel(float32, 0);

    const source = outputCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(outputCtx.destination);

    const { startAt, nextStartTime } = computeNextPlaybackStartTime(
      outputCtx.currentTime,
      nextStartTimeRef.current,
      audioBuffer.duration
    );
    nextStartTimeRef.current = nextStartTime;

    activeSourcesRef.current.add(source);
    setIsModelSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setIsModelSpeaking(false);
      }
    };

    source.start(startAt);
  }, []);

  const startGeminiLiveSession = async () => {
    if (liveStatus === 'connecting' || liveStatus === 'connected') return;
    setLiveError(null);
    setLiveStatus('connecting');
    isMutedRef.current = false;
    setIsLiveMuted(false);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access is not supported in this browser.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      const inputCtx = new AudioCtx({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
      const outputCtx = new AudioCtx({ sampleRate: LIVE_OUTPUT_SAMPLE_RATE });
      await inputCtx.resume();
      await outputCtx.resume();
      inputAudioCtxRef.current = inputCtx;
      outputAudioCtxRef.current = outputCtx;
      nextStartTimeRef.current = 0;

      const wsUrl = buildGeminiLiveWebSocketUrl(liveVoice, studyTopic, getNativeApiBaseUrl());
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            results?: VoiceSearchResultItem[];
          };
          if (msg.type === 'ready') {
            isConnectedRef.current = true;
            setLiveStatus('connected');
          } else if (msg.type === 'audio' && msg.data) {
            scheduleLivePcmPlayback(msg.data);
          } else if (msg.type === 'inputTranscript' && msg.text) {
            appendGeminiLiveChunk('user', msg.text);
          } else if (msg.type === 'outputTranscript' && msg.text) {
            appendGeminiLiveChunk('assistant', msg.text);
          } else if (msg.type === 'searchResults' && Array.isArray(msg.results)) {
            setLiveResults(msg.results);
            // Attach results to the most recent assistant message if present
            setMessages((prev) => {
              const lastIdx = prev.length - 1;
              if (lastIdx >= 0 && prev[lastIdx].role === 'assistant') {
                const updated = [...prev];
                updated[lastIdx] = { ...updated[lastIdx], results: msg.results };
                return updated;
              }
              return prev;
            });
          } else if (msg.type === 'interrupted') {
            stopAllLiveAudioOutput();
          } else if (msg.type === 'error' && msg.message) {
            setLiveError(msg.message);
            setLiveStatus('error');
          } else if (msg.type === 'closed') {
            stopLiveSession();
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        setLiveError('Could not connect to Gemini Live. Switch to OpenRouter Voice anytime.');
        setLiveStatus('error');
        stopLiveSession();
      };

      ws.onclose = () => {
        if (isConnectedRef.current) {
          stopLiveSession();
        }
      };

      const micSource = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (audioEvent) => {
        const socket = wsRef.current;
        if (!socket || socket.readyState !== WebSocket.OPEN || !isConnectedRef.current) return;
        const inputBuffer = audioEvent.inputBuffer.getChannelData(0);

        if (isMutedRef.current) {
          setMicLevel(0);
          return;
        }

        setMicLevel(computeRmsLevel(inputBuffer));
        const resampled = downsampleFloat32To16k(inputBuffer, inputCtx.sampleRate);
        const pcm16 = float32ToInt16Pcm(resampled);
        const base64Audio = int16PcmToBase64(pcm16);
        socket.send(JSON.stringify({ type: 'audio', audio: base64Audio }));
      };

      micSource.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);
      processorNodeRef.current = processor;
    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : 'Unable to start microphone for Gemini Live.'
      );
      setLiveStatus('error');
      stopLiveSession();
    }
  };

  // Transcribe an uploaded audio lecture/note right inside the full-screen chat box
  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setAssistantError('Audio file exceeds the 15 MB limit.');
      return;
    }

    setAssistantError(null);
    setIsTranscribingFile(true);
    try {
      const base64 = await blobToBase64(file);
      const mimeType = normalizeAudioMimeType(file.type || 'audio/mpeg');
      const response = await fetch('/api/gemini/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: base64, mimeType }),
      });
      const data = (await response.json()) as { transcript?: string; error?: string };
      if (!response.ok || !data.transcript) {
        throw new Error(data.error || `Audio transcription failed (HTTP ${response.status}).`);
      }
      setChatInput(data.transcript.trim());
      chatInputRef.current?.focus();
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'Could not transcribe audio file right now.'
      );
    } finally {
      setIsTranscribingFile(false);
    }
  };

  // Result navigation actions (Read or Listen directly inside the app)
  const handleOpenResultToRead = (item: VoiceSearchResultItem) => {
    stopLiveSession();
    updateStage('closed');
    if (item.bookId && item.chapterId && onOpenReader) {
      onOpenReader(item.bookId, item.chapterId, item.clauseId);
      return;
    }
    if (item.masterBookId && onOpenOttEdition) {
      onOpenOttEdition(item.masterBookId, item.editionId);
      return;
    }
    if (item.planQuery && onOpenPlanSearch) {
      onOpenPlanSearch(item.planQuery);
    }
  };

  const handleListenToResult = (item: VoiceSearchResultItem) => {
    stopLiveSession();
    updateStage('closed');
    if (item.bookId && item.chapterId) {
      onOpenReader?.(item.bookId, item.chapterId, item.clauseId);
      onPlayChapterAudio?.(item.bookId, item.chapterId, item.clauseIndex ?? 0);
      return;
    }
    if (item.masterBookId && onOpenOttEdition) {
      onOpenOttEdition(item.masterBookId, item.editionId);
      return;
    }
    if (item.planQuery && onOpenPlanSearch) {
      onOpenPlanSearch(item.planQuery);
    }
  };

  const handleCopyMessage = async (msg: AssistantMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMessageId(msg.id);
      window.setTimeout(() => setCopiedMessageId(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const enterLiveVoiceMode = () => {
    setLiveError(null);
    voiceStt.clearError();
    stopSpeechSynthesis();
    updateStage('fullscreen-live');

    // Start listening immediately within the user click gesture (just like Gemini Live)
    if (liveEngine === 'gemini') {
      void startGeminiLiveSession();
    } else {
      voiceStt.start();
    }
  };

  const handleToggleLiveOrb = () => {
    setLiveError(null);
    voiceStt.clearError();
    if (liveEngine === 'gemini') {
      if (liveStatus === 'connected') {
        const nextMuted = !isLiveMuted;
        isMutedRef.current = nextMuted;
        setIsLiveMuted(nextMuted);
        if (nextMuted) setMicLevel(0);
      } else if (liveStatus !== 'connecting') {
        void startGeminiLiveSession();
      }
      return;
    }

    // OpenRouter Live Voice mode
    if (isModelSpeaking) {
      stopSpeechSynthesis();
    }
    voiceStt.toggle();
  };

  const handleNewChat = () => {
    stopSpeechSynthesis();
    setMessages([]);
    setLiveResults([]);
    setAssistantError(null);
    setLiveError(null);
  };

  const isListeningLive =
    liveEngine === 'openrouter'
      ? voiceStt.isListening
      : liveStatus === 'connected' && !isLiveMuted;

  // Latest user & assistant turns for Live Voice auto-typing captions
  const latestUserMsg = useMemo(
    () => [...messages].reverse().find((m) => m.role === 'user'),
    [messages]
  );
  const latestAssistantMsg = useMemo(
    () => [...messages].reverse().find((m) => m.role === 'assistant'),
    [messages]
  );

  // Compute safe vertical position of the floating round orb cleanly ABOVE the mobile bottom nav bar
  const orbBottomPositionClass = hasActiveAudio && activeTab !== 'read'
    ? 'bottom-[calc(9.6rem+var(--safe-bottom))] lg:bottom-24'
    : isChromeHidden
      ? 'bottom-[calc(1.25rem+var(--safe-bottom))] lg:bottom-7'
      : 'bottom-[calc(5.25rem+var(--safe-bottom))] lg:bottom-7';

  // Reactive visual scale for the Live Voice orb (strictly compositor transform!)
  const liveOrbScale = isModelSpeaking
    ? 1.12
    : isListeningLive
      ? 1 + Math.min(0.18, Math.max(0.06, micLevel * 0.4))
      : isSending || voiceStt.isTranscribing || liveStatus === 'connecting'
        ? 1.05
        : 1;

  return (
    <>
      {/* ===================================================================== */}
      {/* STAGE 1: FLOATING ROUND ORB / BALL ASSISTANT BUTTON ABOVE BOTTOM NAV  */}
      {/* ===================================================================== */}
      {(stage === 'closed' || stage === 'popup') && (
        <div
          className={`fixed right-4 transition-all duration-300 ease-out lg:right-7 ${
            stage === 'popup' ? 'z-[60]' : 'z-40'
          } ${orbBottomPositionClass}`}
        >
          <button
            type="button"
            data-testid="floating-assistant-orb"
            onClick={() => updateStage(stage === 'popup' ? 'closed' : 'popup')}
            aria-label={
              stage === 'popup'
                ? 'Close Constitutional AI Assistant'
                : 'Open Constitutional AI Assistant'
            }
            aria-expanded={stage === 'popup'}
            title="Constitutional AI Voice & Chat Assistant"
            className="group relative flex h-14 w-14 items-center justify-center rounded-full ring-2 ring-white/85 shadow-[0_12px_32px_rgba(37,99,235,0.44)] transition-transform duration-200 hover:scale-105 active:scale-95 dark:ring-slate-900/90 cursor-pointer"
          >
            {(voiceStt.isListening || voiceStt.isTranscribing) && (
              <>
                <span
                  aria-hidden="true"
                  className="voice-pulse-ring pointer-events-none absolute -inset-1 rounded-full border-2 border-sky-400/70"
                />
                <span
                  aria-hidden="true"
                  className="voice-pulse-ring voice-pulse-ring-delay-1 pointer-events-none absolute -inset-1 rounded-full border border-blue-500/50"
                />
              </>
            )}
            {stage === 'popup' ? (
              <span className="relative z-10 flex h-full w-full items-center justify-center rounded-full bg-slate-950 text-white dark:bg-white dark:text-slate-950">
                <X className="h-5 w-5" />
              </span>
            ) : (
              <LuminousOrbGraphic size="md" active />
            )}
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* STAGE 2: SLEEK FLOATING POP-UP SHEET (ABOVE THE ORB & NAV BAR)        */}
      {/* ===================================================================== */}
      {stage === 'popup' && (
        <>
          <div
            aria-hidden="true"
            onClick={() => updateStage('closed')}
            className="fixed inset-0 z-[55] bg-slate-950/25 backdrop-blur-[2px]"
          />

          <section
            role="dialog"
            aria-label="Constitutional AI Assistant Quick Panel"
            data-testid="assistant-popup-card"
            className={`fixed inset-x-3 z-[60] mx-auto max-w-[396px] overflow-hidden rounded-[28px] border border-slate-200/90 bg-white/98 text-slate-900 shadow-[0_24px_64px_rgba(12,16,24,0.22)] backdrop-blur-2xl dark:border-slate-800 dark:bg-[#0E1320]/98 dark:text-slate-100 dark:shadow-[0_24px_64px_rgba(0,0,0,0.65)] sm:inset-x-auto sm:right-5 sm:w-[392px] lg:right-7 ${
              hasActiveAudio && activeTab !== 'read'
                ? 'bottom-[calc(13.8rem+var(--safe-bottom))] lg:bottom-[10.5rem]'
                : 'bottom-[calc(9.5rem+var(--safe-bottom))] lg:bottom-[6.25rem]'
            }`}
          >
            {/* Pop-Up Header */}
            <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="h-8 w-8 shrink-0">
                  <LuminousOrbGraphic size="xs" active />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-sm font-bold text-slate-950 dark:text-white">
                    Constitutional AI
                  </h2>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    Voice &amp; Smart Legal Search
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  data-testid="assistant-expand-fullscreen-btn"
                  onClick={() => updateStage('fullscreen-chat')}
                  aria-label="Open Full-Screen Chat"
                  title="Open Full-Screen Chat"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 text-xs font-semibold text-slate-800 transition hover:bg-blue-50 hover:text-[#2563EB] dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-blue-500/15 dark:hover:text-blue-300 cursor-pointer"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>Full Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateStage('closed')}
                  aria-label="Close quick assistant"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Hero Live Voice Mode Launch Button */}
            <div className="px-4 pb-3">
              <button
                type="button"
                data-testid="popup-live-voice-btn"
                onClick={enterLiveVoiceMode}
                className="flex w-full items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-[#0B1224] via-[#132247] to-[#1D4ED8] px-4 py-3.5 text-left text-white shadow-md shadow-blue-900/20 transition hover:brightness-110 active:scale-[0.99] cursor-pointer"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/25">
                    <AudioWaveform className="h-5 w-5 text-sky-200" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-white">Live Voice Chat</p>
                    <p className="truncate text-[11px] text-blue-100/85">
                      Talk live &amp; auto-type answers with app records
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-blue-200" />
              </button>
            </div>

            {/* Smart One-Tap Starter Prompts */}
            <div className="border-t border-slate-100 px-2 py-1.5 dark:border-slate-800/80">
              {POPUP_STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() =>
                    void submitSmartQuery(prompt, {
                      targetStage: 'fullscreen-chat',
                      speakReply: false,
                    })
                  }
                  className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100/90 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white cursor-pointer"
                >
                  <span className="truncate">{prompt}</span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>

            {/* Gemini-Inspired Live Sound Input Waveform & Pulse Visualizer when Popup is Listening */}
            {(voiceStt.isListening || voiceStt.isTranscribing) && (
              <div className="border-t border-slate-100 px-3 pt-3 dark:border-slate-800/80">
                <VoiceListeningWaveform
                  active={voiceStt.isListening}
                  transcribing={voiceStt.isTranscribing}
                  audioLevel={voiceStt.inputLevel}
                  interimText={voiceStt.interimText}
                  variant="popup"
                  onStop={() => voiceStt.stop()}
                />
              </div>
            )}

            {voiceStt.errorMessage && !voiceStt.isListening && (
              <div className="px-3 pt-2">
                <p
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200"
                >
                  {voiceStt.errorMessage}
                </p>
              </div>
            )}

            {/* Quick Ask Composer (Submitting seamlessly expands into Full-Screen Chat!) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!popupInput.trim()) {
                  updateStage('fullscreen-chat');
                  return;
                }
                void submitSmartQuery(popupInput, {
                  targetStage: 'fullscreen-chat',
                  speakReply: false,
                });
              }}
              className="border-t border-slate-100 p-3 dark:border-slate-800/80"
            >
              <div
                className={`flex items-center gap-1.5 rounded-2xl border px-2.5 py-1.5 transition ${
                  voiceStt.isListening
                    ? 'border-[#2563EB] bg-blue-50/50 ring-2 ring-blue-500/20 dark:border-sky-400/70 dark:bg-[#0B1528]'
                    : 'border-slate-200 bg-slate-50 focus-within:border-[#2563EB] focus-within:bg-white dark:border-slate-700 dark:bg-[#090D16] dark:focus-within:border-blue-500'
                }`}
              >
                <input
                  type="text"
                  value={popupInput}
                  onChange={(e) => setPopupInput(e.target.value)}
                  placeholder={
                    voiceStt.isListening
                      ? 'Listening… speak your question…'
                      : 'Ask anything to open full chat…'
                  }
                  aria-label="Ask Constitutional Assistant"
                  className="h-9 min-w-0 flex-1 bg-transparent px-1.5 text-xs font-medium text-slate-900 outline-none placeholder:text-slate-400 dark:text-white"
                />
                <button
                  type="button"
                  data-testid="popup-mic-btn"
                  onClick={() => voiceStt.toggle()}
                  aria-label={voiceStt.isListening ? 'Stop voice input' : 'Speak question'}
                  aria-pressed={voiceStt.isListening}
                  className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition cursor-pointer ${
                    voiceStt.isListening
                      ? 'bg-[#2563EB] text-white shadow-sm shadow-blue-600/40'
                      : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  {voiceStt.isListening ? (
                    <AudioWaveform className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="submit"
                  aria-label={popupInput.trim() ? 'Send question' : 'Open Full-Screen Chat Box'}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white transition hover:bg-[#1D4ED8] cursor-pointer"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </div>
            </form>
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* STAGE 3: FULL-SCREEN CHAT BOX (CLEAN GEMINI / CHATGPT INTERFACE)      */}
      {/* ===================================================================== */}
      {stage === 'fullscreen-chat' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Constitutional AI Full-Screen Chat"
          data-testid="assistant-fullscreen-chat"
          className="fixed inset-0 z-[70] flex h-[100dvh] w-screen flex-col bg-white text-slate-900 dark:bg-[#090D16] dark:text-slate-100"
          style={{
            paddingTop: 'var(--safe-top, 0px)',
            paddingBottom: 'var(--safe-bottom, 0px)',
          }}
        >
          {/* Minimal Clean Single-Row Top Bar */}
          <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200/70 px-3 sm:px-5 dark:border-slate-800/80">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => updateStage('closed')}
                aria-label="Close full-screen chat"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>

              <div className="flex min-w-0 items-center gap-2">
                <span className="h-7 w-7 shrink-0">
                  <LuminousOrbGraphic size="xs" active />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="truncate font-display text-sm font-bold text-slate-950 dark:text-white">
                      Constitutional AI
                    </h1>
                    <select
                      aria-label="Select AI Model"
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                      className="hidden h-7 max-w-[165px] truncate rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700 outline-none sm:block dark:border-slate-700 dark:bg-[#111726] dark:text-slate-200"
                    >
                      {openRouterModels.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleNewChat}
                  aria-label="Start new conversation"
                  title="New Chat"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                >
                  <SquarePen className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                data-testid="chat-switch-to-live-btn"
                onClick={enterLiveVoiceMode}
                aria-label="Switch to Live Voice Mode"
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#0C1222] px-3.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#1E293B] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] cursor-pointer"
              >
                <AudioWaveform className="h-4 w-4 text-sky-300 dark:text-white" />
                <span>Live Voice</span>
              </button>
            </div>
          </header>

          {/* Main Scrollable Conversation Canvas */}
          <div ref={chatScrollRef} className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
              {messages.length === 0 ? (
                /* Clean Gemini / ChatGPT Empty Welcome State */
                <div className="flex flex-col items-center justify-center py-8 text-center sm:py-14">
                  <div className="h-16 w-16 shadow-[0_14px_38px_rgba(37,99,235,0.34)] rounded-full">
                    <LuminousOrbGraphic size="md" active />
                  </div>
                  <h2 className="mt-5 font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                    How can I help you study today?
                  </h2>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                    Ask for any Book, Article, Section, or Case Law. Responses type out live with
                    one-tap Read &amp; Listen links.
                  </p>

                  <div className="mt-8 grid w-full grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                    {FULLSCREEN_WELCOME_PROMPTS.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() =>
                          void submitSmartQuery(item.prompt, {
                            targetStage: 'fullscreen-chat',
                            speakReply: false,
                          })
                        }
                        className="group flex min-h-[68px] flex-col justify-between rounded-2xl border border-slate-200/90 bg-slate-50/70 p-4 transition hover:border-blue-500/60 hover:bg-white dark:border-slate-800 dark:bg-[#111726]/80 dark:hover:border-blue-500/50 dark:hover:bg-[#141C2E] cursor-pointer"
                      >
                        <span className="font-display text-sm font-bold text-slate-900 group-hover:text-[#2563EB] dark:text-white dark:group-hover:text-blue-400">
                          {item.title}
                        </span>
                        <span className="mt-1 line-clamp-1 text-xs text-slate-500 dark:text-slate-400">
                          {item.prompt}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                /* Conversational Thread */
                messages.map((msg, msgIndex) => {
                  const isUser = msg.role === 'user';
                  const isTyping = !isUser && msg.displayedLength < msg.content.length;
                  const visibleText = isUser ? msg.content : msg.content.slice(0, msg.displayedLength);
                  const isLastMessage = msgIndex === messages.length - 1;
                  const followUps =
                    !isUser && !isTyping && isLastMessage && !isSending
                      ? buildFollowUpSuggestions(msg.query ?? '', msg.results ?? [])
                      : [];

                  if (isUser) {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[85%] rounded-3xl bg-slate-100 px-4 py-3 text-[15px] leading-relaxed text-slate-900 dark:bg-[#172033] dark:text-white sm:max-w-[75%]">
                          {msg.content}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <article
                      key={msg.id}
                      data-testid="assistant-chat-reply"
                      className="flex items-start gap-3 sm:gap-4"
                    >
                      <span className="mt-0.5 h-7 w-7 shrink-0">
                        <LuminousOrbGraphic size="xs" active={isTyping} />
                      </span>

                      <div className="min-w-0 flex-1 space-y-3">
                        <FormattedAssistantText text={visibleText} isTyping={isTyping} />

                        {/* Fetched In-App Records (Books, Articles, Sections, Case Laws, Plans) */}
                        {msg.results && msg.results.length > 0 && (
                          <div
                            data-testid="assistant-fetched-results"
                            className="mt-3 divide-y divide-slate-200/80 rounded-2xl border border-slate-200/90 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0F1524]"
                          >
                            {msg.results.slice(0, 4).map((item) => {
                              const KindIcon = getResultKindIcon(item.kind);
                              const canListen = Boolean(item.bookId && item.chapterId);

                              return (
                                <div
                                  key={item.id}
                                  className="flex flex-col gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <div className="flex min-w-0 items-start gap-2.5">
                                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-400">
                                      <KindIcon className="h-4 w-4" />
                                    </span>
                                    <div className="min-w-0">
                                      <p className="truncate font-display text-sm font-bold text-slate-950 dark:text-white">
                                        {item.title}
                                      </p>
                                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                        {getResultKindLabel(item.kind)} · {item.subtitle}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-2 pl-10 sm:pl-0">
                                    <button
                                      type="button"
                                      data-testid={`assistant-read-${item.id}`}
                                      onClick={() => handleOpenResultToRead(item)}
                                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 text-xs font-bold text-white transition hover:bg-[#1D4ED8] cursor-pointer"
                                    >
                                      <BookOpen className="h-3.5 w-3.5" />
                                      <span>Open &amp; Read</span>
                                    </button>
                                    {canListen && (
                                      <button
                                        type="button"
                                        data-testid={`assistant-listen-${item.id}`}
                                        onClick={() => handleListenToResult(item)}
                                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 transition hover:border-blue-500 hover:text-[#2563EB] dark:border-slate-700 dark:bg-[#141C2E] dark:text-slate-100 cursor-pointer"
                                      >
                                        <Headphones className="h-3.5 w-3.5" />
                                        <span>Listen</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Subtle Typing Skip Control while Character-by-Character Stream is Active */}
                        {isTyping ? (
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              data-testid="typewriter-skip-btn"
                              onClick={() => handleCompleteTypingNow(msg.id)}
                              className="text-xs font-medium text-slate-400 transition hover:text-[#2563EB] dark:text-slate-500 dark:hover:text-sky-400 cursor-pointer"
                            >
                              Show full answer
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <button
                              type="button"
                              onClick={() => {
                                if (speakingMessageId === msg.id) {
                                  stopSpeechSynthesis();
                                } else {
                                  speakTextAloud(msg.content, msg.id);
                                }
                              }}
                              aria-label={
                                speakingMessageId === msg.id
                                  ? 'Stop reading reply aloud'
                                  : 'Read reply aloud'
                              }
                              className="inline-flex min-h-[32px] items-center gap-1 font-medium transition hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              {speakingMessageId === msg.id ? (
                                <>
                                  <Square className="h-3.5 w-3.5 fill-current text-[#2563EB]" />
                                  <span>Stop</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="h-3.5 w-3.5" />
                                  <span>Listen</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(msg)}
                              aria-label="Copy response"
                              className="inline-flex min-h-[32px] items-center gap-1 font-medium transition hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              {copiedMessageId === msg.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>

                            {msg.model && (
                              <span className="max-w-[160px] truncate font-mono text-[11px] text-slate-400">
                                · {msg.model}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Context-Aware Smart Follow-Up Prompts */}
                        {followUps.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {followUps.map((prompt) => (
                              <button
                                key={prompt}
                                type="button"
                                onClick={() =>
                                  void submitSmartQuery(prompt, {
                                    targetStage: 'fullscreen-chat',
                                    speakReply: false,
                                  })
                                }
                                className="rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:border-blue-500 hover:text-[#2563EB] dark:border-slate-800 dark:bg-[#111726] dark:text-slate-300 dark:hover:border-blue-500 dark:hover:text-blue-400 cursor-pointer"
                              >
                                {prompt}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })
              )}

              {/* Active Thinking Indicator */}
              {isSending && (
                <div className="flex items-center gap-3 sm:gap-4">
                  <span className="h-7 w-7 shrink-0">
                    <LuminousOrbGraphic size="xs" active />
                  </span>
                  <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
                    <span>Searching app library &amp; composing answer…</span>
                  </div>
                </div>
              )}

              {/* Error Banner */}
              {assistantError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{assistantError}</span>
                </div>
              )}
            </div>
          </div>

          {/* Floating Bottom Gemini / ChatGPT Composer Bar */}
          <div className="shrink-0 border-t border-slate-200/60 bg-white/95 px-3 py-3 backdrop-blur-xl sm:px-6 dark:border-slate-800/70 dark:bg-[#090D16]/95">
            {(voiceStt.isListening || voiceStt.isTranscribing) && (
              <div className="mx-auto mb-2.5 w-full max-w-3xl">
                <VoiceListeningWaveform
                  active={voiceStt.isListening}
                  transcribing={voiceStt.isTranscribing}
                  audioLevel={voiceStt.inputLevel}
                  interimText={voiceStt.interimText}
                  variant="compact"
                  onStop={() => voiceStt.stop()}
                />
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitSmartQuery(chatInput, {
                  targetStage: 'fullscreen-chat',
                  speakReply: false,
                });
              }}
              className="mx-auto flex w-full max-w-3xl items-center gap-1.5 rounded-[26px] border border-slate-200 bg-slate-50 p-1.5 shadow-sm transition focus-within:border-[#2563EB] focus-within:bg-white focus-within:shadow-md dark:border-slate-800 dark:bg-[#111726] dark:focus-within:border-blue-500"
            >
              <input
                ref={audioFileInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={handleAudioFileUpload}
              />

              <button
                type="button"
                onClick={() => audioFileInputRef.current?.click()}
                disabled={isTranscribingFile}
                aria-label="Transcribe audio file into chat"
                title="Upload audio to transcribe"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
              >
                {isTranscribingFile ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
                ) : (
                  <FileAudio className="h-4 w-4" />
                )}
              </button>

              <input
                ref={chatInputRef}
                type="text"
                data-testid="assistant-fullscreen-input"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={
                  voiceStt.isListening
                    ? 'Listening… speak your question…'
                    : isTranscribingFile
                      ? 'Transcribing audio file…'
                      : 'Ask anything about laws, books…'
                }
                aria-label="Message Constitutional AI"
                className="h-10 min-w-0 flex-1 bg-transparent px-1 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white"
              />

              <button
                type="button"
                data-testid="chat-mic-dictate-btn"
                onClick={() => voiceStt.toggle()}
                aria-label={voiceStt.isListening ? 'Stop voice dictation' : 'Dictate with voice'}
                title="Voice dictation"
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition cursor-pointer ${
                  voiceStt.isListening
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}
              >
                {voiceStt.isTranscribing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : voiceStt.isListening ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>

              {chatInput.trim().length > 0 ? (
                <button
                  type="submit"
                  data-testid="assistant-fullscreen-send-btn"
                  disabled={isSending}
                  aria-label="Send message"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white transition hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                >
                  {isSending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={enterLiveVoiceMode}
                  aria-label="Start Live Voice conversation"
                  title="Live Voice Mode"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-950 text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200 cursor-pointer"
                >
                  <AudioWaveform className="h-4 w-4" />
                </button>
              )}
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* STAGE 4: FULL-SCREEN LIVE VOICE MODE (GEMINI LIVE AURORA EXPERIENCE)  */}
      {/* ===================================================================== */}
      {stage === 'fullscreen-live' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Constitutional AI Live Voice Mode"
          data-testid="assistant-fullscreen-live"
          className="fixed inset-0 z-[70] flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#050812] text-white"
          style={{
            paddingTop: 'var(--safe-top, 0px)',
            paddingBottom: 'var(--safe-bottom, 0px)',
          }}
        >
          {/* Gemini-Inspired Atmospheric Bottom Cobalt Aurora */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[48vh] transition-opacity duration-500"
            style={{
              opacity: isListeningLive || isModelSpeaking ? 0.92 : 0.55,
              background:
                'radial-gradient(ellipse 85% 65% at 50% 100%, rgba(37, 99, 235, 0.52) 0%, rgba(14, 165, 233, 0.22) 42%, rgba(5, 8, 18, 0) 78%)',
            }}
          />

          {/* Top Bar */}
          <header className="relative z-10 flex h-14 shrink-0 items-center justify-between gap-2 px-4 sm:px-6">
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-full border border-white/15 bg-white/5 p-0.5 backdrop-blur-md">
                <button
                  type="button"
                  data-testid="live-engine-openrouter"
                  onClick={() => {
                    if (liveEngine !== 'openrouter') {
                      stopLiveSession();
                      setLiveError(null);
                      setLiveEngine('openrouter');
                    }
                  }}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    liveEngine === 'openrouter'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  OpenRouter Voice
                </button>
                <button
                  type="button"
                  data-testid="live-engine-gemini"
                  onClick={() => {
                    if (liveEngine !== 'gemini') {
                      stopLiveSession();
                      setLiveError(null);
                      setLiveEngine('gemini');
                    }
                  }}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    liveEngine === 'gemini'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Gemini Live
                </button>
              </div>

              {liveEngine === 'gemini' && (
                <select
                  aria-label="Select Gemini Live Voice"
                  value={liveVoice}
                  disabled={liveStatus === 'connecting' || liveStatus === 'connected'}
                  onChange={(e) => setLiveVoice(e.target.value as (typeof LIVE_VOICES)[number])}
                  className="hidden h-8 rounded-full border border-white/15 bg-white/10 px-2.5 text-[11px] font-semibold text-white outline-none sm:block"
                >
                  {LIVE_VOICES.map((voice) => (
                    <option key={voice} value={voice} className="bg-slate-950 text-white">
                      {voice}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              {liveEngine === 'openrouter' && (
                <button
                  type="button"
                  onClick={() => {
                    if (autoSpeakLive) stopSpeechSynthesis();
                    setAutoSpeakLive((prev) => !prev);
                  }}
                  aria-label={autoSpeakLive ? 'Mute spoken answers' : 'Unmute spoken answers'}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
                >
                  {autoSpeakLive ? (
                    <Volume2 className="h-4 w-4 text-sky-300" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-slate-400" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => updateStage('closed')}
                aria-label="Close Live Voice"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Center Focal Orb + Live Auto-Typing Captions + Fetched Records */}
          <main className="relative z-10 flex flex-1 flex-col items-center justify-between overflow-y-auto px-5 py-4">
            {/* Orb Stage */}
            <div className="flex flex-col items-center pt-4 sm:pt-8">
              <div className="relative flex h-48 w-48 items-center justify-center">
                {/* Expanding concentric Gemini-style pulse rings when actively listening or speaking */}
                {(isListeningLive || isModelSpeaking) && (
                  <>
                    <span
                      aria-hidden="true"
                      className="voice-pulse-ring pointer-events-none absolute inset-4 rounded-full border border-sky-400/50 bg-blue-500/10"
                    />
                    <span
                      aria-hidden="true"
                      className="voice-pulse-ring voice-pulse-ring-delay-1 pointer-events-none absolute inset-4 rounded-full border border-cyan-300/40"
                    />
                    <span
                      aria-hidden="true"
                      className="voice-pulse-ring voice-pulse-ring-delay-2 pointer-events-none absolute inset-4 rounded-full border border-blue-400/35"
                    />
                  </>
                )}

                {/* Outer reactive halo (compositor-only scale) */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full bg-blue-500/25 blur-2xl transition-transform duration-200"
                  style={{ transform: `scale(${liveOrbScale * 1.12})` }}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-4 rounded-full border border-sky-300/25 transition-transform duration-200"
                  style={{ transform: `scale(${liveOrbScale * 1.04})` }}
                />

                <button
                  type="button"
                  data-testid="live-voice-orb-btn"
                  onClick={handleToggleLiveOrb}
                  aria-label={isListeningLive ? 'Pause live listening' : 'Tap orb to speak'}
                  className="relative h-36 w-36 rounded-full shadow-[0_0_64px_rgba(59,130,246,0.55)] ring-1 ring-white/30 transition-transform duration-200 active:scale-95 cursor-pointer"
                  style={{ transform: `scale(${liveOrbScale})` }}
                >
                  <LuminousOrbGraphic size="lg" active={isListeningLive || isModelSpeaking} />
                </button>
              </div>

              <VoiceListeningWaveform
                active={isListeningLive || isModelSpeaking}
                transcribing={voiceStt.isTranscribing}
                audioLevel={liveEngine === 'gemini' ? micLevel : voiceStt.inputLevel}
                variant="live-stage"
              />

              <p className="mt-4 font-display text-lg font-bold tracking-tight text-white">
                {isSending || voiceStt.isTranscribing
                  ? 'Thinking & searching library…'
                  : liveStatus === 'connecting'
                    ? 'Connecting to Gemini Live…'
                    : isModelSpeaking
                      ? 'Speaking…'
                      : isListeningLive
                        ? 'Listening…'
                        : 'Tap the orb to speak'}
              </p>

              <p className="mt-1 text-center text-xs text-slate-400">
                {voiceStt.interimText
                  ? `“${voiceStt.interimText}”`
                  : geminiConfigured === false && liveEngine === 'gemini'
                    ? 'Switch to OpenRouter Voice for instant speech search'
                    : 'Ask for any Book, Article, Section, or Case Law'}
              </p>
            </div>

            {/* Live Auto-Typing Captions */}
            <div className="my-4 w-full max-w-2xl space-y-3 text-center">
              {latestUserMsg && (
                <p className="text-xs font-medium text-sky-200/80">
                  You: “{latestUserMsg.content}”
                </p>
              )}

              {latestAssistantMsg ? (
                <div
                  data-testid="live-voice-auto-caption"
                  className="mx-auto max-h-44 overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3.5 text-left text-sm leading-relaxed text-slate-100 backdrop-blur-md"
                >
                  <span>
                    {latestAssistantMsg.content.slice(0, latestAssistantMsg.displayedLength)}
                  </span>
                  {latestAssistantMsg.displayedLength < latestAssistantMsg.content.length && (
                    <span
                      data-testid="live-typewriter-cursor"
                      aria-hidden="true"
                      className="typewriter-caret ml-0.5 inline-block h-4 w-0.5 rounded-full bg-sky-400 align-middle"
                    />
                  )}
                </div>
              ) : (
                /* Clean Quick Voice Triggers when Idle */
                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  {POPUP_STARTER_PROMPTS.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() =>
                        void submitSmartQuery(cmd, {
                          targetStage: 'fullscreen-live',
                          speakReply: autoSpeakLive,
                        })
                      }
                      className="rounded-full border border-white/15 bg-white/[0.07] px-3.5 py-2 text-xs font-medium text-slate-200 backdrop-blur-md transition hover:border-sky-400/60 hover:bg-white/15 hover:text-white cursor-pointer"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              )}

              {(liveError || voiceStt.errorMessage) && (
                <p
                  role="alert"
                  className="mx-auto max-w-md rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200"
                >
                  {liveError || voiceStt.errorMessage}
                </p>
              )}

              {/* Subtle Live Text Ask Fallback (ensures Live Voice stays interactive even when mic is unavailable) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = liveQuickInput.trim();
                  if (!q) return;
                  setLiveQuickInput('');
                  if (
                    liveEngine === 'gemini' &&
                    wsRef.current &&
                    wsRef.current.readyState === WebSocket.OPEN
                  ) {
                    wsRef.current.send(JSON.stringify({ type: 'text', text: q }));
                    appendGeminiLiveChunk('user', q);
                    const instantHits = searchAppCatalog(q, { books, plans, language, limit: 6 });
                    if (instantHits.length > 0) setLiveResults(instantHits);
                    return;
                  }
                  void submitSmartQuery(q, {
                    targetStage: 'fullscreen-live',
                    speakReply: autoSpeakLive,
                  });
                }}
                className="mx-auto flex w-full max-w-md items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 backdrop-blur-md focus-within:border-sky-400/60"
              >
                <input
                  type="text"
                  data-testid="live-voice-quick-input"
                  value={liveQuickInput}
                  onChange={(e) => setLiveQuickInput(e.target.value)}
                  placeholder="Or type to ask live…"
                  aria-label="Ask Live Voice Assistant"
                  className="h-9 min-w-0 flex-1 bg-transparent px-1.5 text-xs text-white outline-none placeholder:text-slate-400"
                />
                <button
                  type="submit"
                  disabled={isSending || !liveQuickInput.trim()}
                  aria-label="Send live voice question"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white transition hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </form>

              {/* Fetched In-App Records inside Live Voice Mode */}
              {liveResults.length > 0 && (
                <div className="mx-auto flex w-full max-w-2xl gap-2.5 overflow-x-auto pb-1 pt-2 text-left">
                  {liveResults.slice(0, 4).map((item) => {
                    const KindIcon = getResultKindIcon(item.kind);
                    const canListen = Boolean(item.bookId && item.chapterId);

                    return (
                      <div
                        key={item.id}
                        className="flex w-64 shrink-0 flex-col justify-between rounded-2xl border border-white/15 bg-white/[0.08] p-3 backdrop-blur-md"
                      >
                        <div className="flex items-start gap-2">
                          <KindIcon className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
                          <div className="min-w-0">
                            <p className="truncate font-display text-xs font-bold text-white">
                              {item.title}
                            </p>
                            <p className="truncate text-[11px] text-slate-300">
                              {item.subtitle}
                            </p>
                          </div>
                        </div>

                        <div className="mt-2.5 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenResultToRead(item)}
                            className="inline-flex min-h-[32px] flex-1 items-center justify-center gap-1 rounded-xl bg-[#2563EB] px-2.5 text-[11px] font-bold text-white transition hover:bg-[#1D4ED8] cursor-pointer"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>Read</span>
                          </button>
                          {canListen && (
                            <button
                              type="button"
                              onClick={() => handleListenToResult(item)}
                              className="inline-flex min-h-[32px] flex-1 items-center justify-center gap-1 rounded-xl border border-white/20 bg-white/10 px-2.5 text-[11px] font-bold text-white transition hover:bg-white/20 cursor-pointer"
                            >
                              <Headphones className="h-3.5 w-3.5" />
                              <span>Listen</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="h-2" />
          </main>

          {/* Bottom Gemini Live 3-Button Control Dock */}
          <footer className="relative z-10 flex shrink-0 items-center justify-center gap-5 px-4 pb-6 pt-3">
            <button
              type="button"
              onClick={handleToggleLiveOrb}
              aria-label={isListeningLive ? 'Stop listening' : 'Start speaking'}
              className={`flex h-14 w-14 items-center justify-center rounded-full border transition cursor-pointer ${
                isListeningLive
                  ? 'border-sky-400/60 bg-[#2563EB] text-white shadow-lg shadow-blue-600/40'
                  : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {liveEngine === 'gemini' && liveStatus === 'connected' && isLiveMuted ? (
                <MicOff className="h-6 w-6 text-rose-300" />
              ) : isListeningLive ? (
                <AudioWaveform className="h-6 w-6" />
              ) : (
                <Mic className="h-6 w-6" />
              )}
            </button>

            <button
              type="button"
              data-testid="live-switch-to-chat-btn"
              onClick={() => updateStage('fullscreen-chat')}
              aria-label="Open Full-Screen Chat Box"
              title="Open Full-Screen Chat"
              className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
            >
              <MessageSquare className="h-5 w-5" />
            </button>

            <button
              type="button"
              data-testid="live-end-call-btn"
              onClick={() => {
                stopLiveSession();
                updateStage('closed');
              }}
              aria-label="End Live Voice session"
              title="End Live Voice"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg shadow-rose-900/40 transition hover:bg-rose-500 cursor-pointer"
            >
              <X className="h-6 w-6" />
            </button>
          </footer>
        </div>
      )}
    </>
  );
}
