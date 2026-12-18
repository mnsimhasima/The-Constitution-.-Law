import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageCode } from '../types/library';
import { normalizeAudioMimeType } from '../utils/liveAudioPcm';
import {
  formatDictationError,
  getSpeechRecognitionConstructor,
  mapLanguageToSpeechLocale,
  type SpeechRecognitionInstance,
} from '../utils/speechDictation';

interface UseVoiceSearchOptions {
  language: LanguageCode;
  onTranscript: (text: string, isFinal: boolean) => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded voice clip.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Reusable Speech-to-Text hook for search bars and hands-free voice queries.
 * Uses browser Web Speech API when available, and gracefully falls back to
 * MediaRecorder + server-side Gemini Transcribe (/api/gemini/transcribe).
 */
export function useVoiceSearch({ language, onTranscript }: UseVoiceSearchOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [inputLevel, setInputLevel] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const meterAudioCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const skipRecorderTranscribeRef = useRef<boolean>(false);
  const fallingBackRef = useRef<boolean>(false);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const stopMetering = useCallback(() => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (meterAudioCtxRef.current) {
      void meterAudioCtxRef.current.close().catch(() => {});
      meterAudioCtxRef.current = null;
    }
    setInputLevel(0);
  }, []);

  const startMetering = useCallback(
    (stream: MediaStream) => {
      stopMetering();
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        meterAudioCtxRef.current = ctx;

        const data = new Uint8Array(analyser.frequencyBinCount);
        meterTimerRef.current = window.setInterval(() => {
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i += 1) {
            const norm = (data[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / data.length);
          setInputLevel(Math.min(1, rms * 3.4));
        }, 70);
      } catch {
        // Non-fatal: visualizer falls back to smooth harmonic waveform animation
      }
    },
    [stopMetering]
  );

  const stop = useCallback(() => {
    skipRecorderTranscribeRef.current = false;
    fallingBackRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    stopMetering();
    setIsListening(false);
    setInterimText('');
  }, [stopMetering]);

  const cancel = useCallback(() => {
    skipRecorderTranscribeRef.current = true;
    fallingBackRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort?.();
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    stopMetering();
    setIsListening(false);
    setInterimText('');
  }, [stopMetering]);

  const startFallbackRecorder = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMessage('Microphone access is not available in this browser.');
      setIsListening(false);
      return;
    }

    try {
      skipRecorderTranscribeRef.current = false;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];

      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime = preferred.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          chunksRef.current.push(evt.data);
        }
      };

      recorder.onstop = async () => {
        stopMetering();
        setIsListening(false);
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        if (skipRecorderTranscribeRef.current) {
          skipRecorderTranscribeRef.current = false;
          chunksRef.current = [];
          return;
        }
        const mime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        if (blob.size === 0) return;

        setIsTranscribing(true);
        try {
          const base64 = await blobToBase64(blob);
          const resp = await fetch('/api/gemini/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: normalizeAudioMimeType(mime),
              prompt:
                'Transcribe this short spoken search query for a legal and constitutional library. Return only the spoken query text.',
            }),
          });
          const data = (await resp.json()) as { transcript?: string; error?: string };
          if (!resp.ok) {
            throw new Error(data.error || 'Voice transcription failed.');
          }
          const clean = (data.transcript ?? '').trim();
          if (clean) {
            onTranscriptRef.current(clean, true);
          }
        } catch (err) {
          setErrorMessage(
            err instanceof Error ? err.message : 'Unable to transcribe spoken search.'
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start();
      startMetering(stream);
      setIsListening(true);
      setErrorMessage(null);
    } catch (err) {
      stopMetering();
      setErrorMessage(
        err instanceof Error ? err.message : 'Microphone permission was denied.'
      );
      setIsListening(false);
    }
  }, [startMetering, stopMetering]);

  const start = useCallback(() => {
    setErrorMessage(null);
    setInterimText('');
    fallingBackRef.current = false;

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      void startFallbackRecorder();
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = mapLanguageToSpeechLocale(language);

      let latestText = '';
      let deliveredFinal = false;

      recognition.onstart = () => {
        setIsListening(true);
        setErrorMessage(null);
      };

      recognition.onresult = (event) => {
        let finalText = '';
        let interim = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const spoken = result?.[0]?.transcript ?? '';
          if (result?.isFinal) {
            finalText += `${spoken} `;
          } else {
            interim += spoken;
          }
        }
        const combined = (finalText || interim).trim();
        latestText = combined;
        setInterimText(interim.trim());
        if (finalText.trim()) {
          deliveredFinal = true;
          onTranscriptRef.current(finalText.trim(), true);
        } else if (interim.trim()) {
          onTranscriptRef.current(interim.trim(), false);
        }
      };

      recognition.onerror = (event) => {
        const code = event.error;
        recognitionRef.current = null;
        setInterimText('');

        // In embedded iframes or Android WebViews, Web Speech API frequently throws
        // 'network', 'service-not-allowed', or 'language-not-supported'. Automatically
        // fall back to MediaRecorder + /api/gemini/transcribe so voice keeps working!
        if (
          code === 'network' ||
          code === 'service-not-allowed' ||
          code === 'language-not-supported'
        ) {
          fallingBackRef.current = true;
          void startFallbackRecorder();
          return;
        }

        const msg = formatDictationError(code);
        if (msg) setErrorMessage(msg);
        setIsListening(false);
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (fallingBackRef.current) {
          fallingBackRef.current = false;
          return;
        }
        setIsListening(false);
        setInterimText('');
        if (latestText && !deliveredFinal) {
          onTranscriptRef.current(latestText, true);
          latestText = '';
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      void startFallbackRecorder();
    }
  }, [language, startFallbackRecorder]);

  const toggle = useCallback(() => {
    if (isListening) {
      stop();
    } else {
      start();
    }
  }, [isListening, start, stop]);

  const clearError = useCallback(() => setErrorMessage(null), []);

  useEffect(() => {
    return () => {
      skipRecorderTranscribeRef.current = true;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort?.();
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      stopMetering();
    };
  }, [stopMetering]);

  return {
    isListening,
    isTranscribing,
    interimText,
    errorMessage,
    inputLevel,
    start,
    stop,
    cancel,
    toggle,
    clearError,
  };
}
