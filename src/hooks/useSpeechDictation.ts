import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageCode } from '../types/library';
import {
  formatDictationError,
  getSpeechRecognitionConstructor,
  mapLanguageToSpeechLocale,
  type SpeechRecognitionInstance,
} from '../utils/speechDictation';

interface UseSpeechDictationOptions {
  language: LanguageCode;
  onFinalTranscript: (transcript: string) => void;
}

export function useSpeechDictation({
  language,
  onFinalTranscript,
}: UseSpeechDictationOptions) {
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;

  const isSupported = Boolean(getSpeechRecognitionConstructor());

  const stop = useCallback(() => {
    const instance = recognitionRef.current;
    if (instance) {
      try {
        instance.stop();
      } catch {
        // Ignore already-stopped errors
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const start = useCallback(() => {
    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      setErrorMessage('Voice dictation is not supported in this browser.');
      return;
    }

    setErrorMessage(null);
    setInterimTranscript('');

    // Cleanly stop any prior session before creating a new one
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
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = mapLanguageToSpeechLocale(language);

      recognition.onstart = () => {
        setIsListening(true);
        setErrorMessage(null);
      };

      recognition.onresult = (event) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const spoken = result?.[0]?.transcript ?? '';
          if (result?.isFinal) {
            finalChunk += `${spoken} `;
          } else {
            interimChunk += spoken;
          }
        }
        if (finalChunk.trim()) {
          onFinalRef.current(finalChunk.trim());
        }
        setInterimTranscript(interimChunk.trim());
      };

      recognition.onerror = (event) => {
        const msg = formatDictationError(event.error);
        if (msg) {
          setErrorMessage(msg);
        }
        setIsListening(false);
        setInterimTranscript('');
        recognitionRef.current = null;
      };

      recognition.onend = () => {
        setIsListening(false);
        setInterimTranscript('');
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      setErrorMessage('Unable to start microphone dictation right now.');
      recognitionRef.current = null;
    }
  }, [language]);

  const toggle = useCallback(() => {
    if (isListening) {
      stop();
    } else {
      start();
    }
  }, [isListening, start, stop]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  useEffect(() => {
    return () => {
      const instance = recognitionRef.current;
      if (instance) {
        try {
          instance.stop();
        } catch {
          // Ignore unmount stop errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    interimTranscript,
    errorMessage,
    start,
    stop,
    toggle,
    clearError,
  };
}
