import type { LanguageCode } from '../types/library';

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

const LANGUAGE_TO_SPEECH_LOCALE: Record<LanguageCode, string> = {
  en: 'en-US',
  te: 'te-IN',
  hi: 'hi-IN',
  es: 'es-ES',
  fr: 'fr-FR',
  ar: 'ar-SA',
};

export function mapLanguageToSpeechLocale(language: LanguageCode): string {
  return LANGUAGE_TO_SPEECH_LOCALE[language] ?? 'en-US';
}

export function getSpeechRecognitionConstructor(
  win: unknown = typeof window !== 'undefined' ? window : undefined
): SpeechRecognitionConstructor | null {
  if (!win || typeof win !== 'object') return null;
  const candidate = win as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

/**
 * Joins newly dictated speech cleanly onto an existing note draft without double spaces.
 */
export function mergeDictatedTranscript(existingDraft: string, spokenChunk: string): string {
  const cleanSpoken = spokenChunk.replace(/\s+/g, ' ').trim();
  if (!cleanSpoken) return existingDraft;
  const cleanExisting = existingDraft.trimEnd();
  if (!cleanExisting) return cleanSpoken;
  return `${cleanExisting} ${cleanSpoken}`;
}

export function formatDictationError(errorCode: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Allow mic access in your browser to dictate notes.';
    case 'no-speech':
      return 'No speech detected. Tap the microphone and speak again.';
    case 'audio-capture':
      return 'No microphone was found on this device.';
    case 'network':
      return 'Speech recognition needs a network connection in this browser.';
    case 'aborted':
      return '';
    default:
      return 'Voice dictation could not complete. Try speaking again or type your note.';
  }
}
