export const WELCOME_TOUR_STORAGE_KEY = 'constitution_law_welcome_tour_v1';

export type WelcomeTourActionKind =
  | 'open-ambedkar'
  | 'open-books-structures'
  | 'play-manual-audio';

export interface WelcomeTourHighlight {
  indexLabel: string;
  heading: string;
  detail: string;
}

export interface WelcomeTourStep {
  id: string;
  stepNumber: number;
  kicker: string;
  title: string;
  summary: string;
  coverImage: string;
  coverAlt: string;
  coverTitle: string;
  coverMeta: string;
  highlights: readonly WelcomeTourHighlight[];
  actionLabel: string;
  actionKind: WelcomeTourActionKind;
}

export interface TourStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const AMBEDKAR_HISTORY_COVER =
  '/src/assets/images/cover_ambedkar_history_1795263695726.jpg';
export const CONSTITUTION_ARCH_COVER =
  '/src/assets/images/cover_india_constitution_1795262284980.jpg';
export const AMBEDKAR_AUDIO_COVER =
  '/src/assets/images/cover_ambedkar_audio_1795493612455.jpg';

export const WELCOME_TOUR_STEPS: readonly WelcomeTourStep[] = [
  {
    id: 'ambedkar-legacy',
    stepNumber: 1,
    kicker: 'Step 1 of 3 · Constitutional Heritage',
    title: 'Explore Dr. B. R. Ambedkar’s Living Legal Library',
    summary:
      'Start with primary constitutional texts, statutory codes, and Dr. B. R. Ambedkar’s biography—structured chapter by chapter with plain-language explanations and practical examples.',
    coverImage: AMBEDKAR_HISTORY_COVER,
    coverAlt:
      'Cobalt hardcover volume honoring Dr. B. R. Ambedkar with round spectacles and fountain pen on sandstone steps',
    coverTitle: 'Dr. B. R. Ambedkar: Architect of Equality',
    coverMeta: '1891–1956 · Constitutional History · Bilingual Study',
    highlights: [
      {
        indexLabel: '01',
        heading: 'Primary Text + Plain Meaning',
        detail:
          'Every Article, Section, and Biography Topic pairs authentic legal wording with clear citizen explanations.',
      },
      {
        indexLabel: '02',
        heading: 'Tap-to-Define Legal Glossary',
        detail:
          'Click highlighted constitutional terms inside the reader to open concise definitions and citations.',
      },
      {
        indexLabel: '03',
        heading: 'Daily Streak & Study Plans',
        detail:
          'Read or listen for a few minutes each day to maintain your streak and export clean chapter PDFs.',
      },
    ],
    actionLabel: 'Read Ambedkar Biography',
    actionKind: 'open-ambedkar',
  },
  {
    id: 'unified-library',
    stepNumber: 2,
    kicker: 'Step 2 of 3 · Unified Navigation',
    title: 'Navigate the Unified Books & Structures Library',
    summary:
      'All Master Books, manually authored language editions, and structured chapters live together inside Library → Books & Structures—no fragmented tabs or machine translation.',
    coverImage: CONSTITUTION_ARCH_COVER,
    coverAlt:
      'Editorial hardcover book cover featuring sandstone constitutional arches in soft architectural light',
    coverTitle: 'Books & Structures Explorer',
    coverMeta: 'Master Books · Native Language Editions · Offline Delta-Sync',
    highlights: [
      {
        indexLabel: '01',
        heading: 'Pick a Master Book',
        detail:
          'Choose Constitution of India, statutory Acts, or Dr. Ambedkar’s history from one unified catalog.',
      },
      {
        indexLabel: '02',
        heading: 'Switch Native Language Editions',
        detail:
          'Toggle seamlessly between English, Telugu, Kannada, Tamil, Malayalam, and Hindi authored editions.',
      },
      {
        indexLabel: '03',
        heading: 'Download & Sync Offline',
        detail:
          'Save full editions locally for offline study; incremental Delta-Sync downloads only updated nodes when reconnected.',
      },
    ],
    actionLabel: 'Open Books & Structures',
    actionKind: 'open-books-structures',
  },
  {
    id: 'manual-audio',
    stepNumber: 3,
    kicker: 'Step 3 of 3 · Studio Narration',
    title: 'Listen with 1\u2011to\u20111 Manual Audio Playback',
    summary:
      'Every book overview, chapter, article, section, and topic links directly to studio-recorded audio files stored in cloud audio storage—never robotic text-to-speech.',
    coverImage: AMBEDKAR_AUDIO_COVER,
    coverAlt:
      'Study desk with framed portrait of Dr. B. R. Ambedkar, open Constitution of India Preamble, brass lamp, and studio broadcast microphone',
    coverTitle: 'Studio Audio & Native Narration',
    coverMeta: '1-to-1 Block Sync · 0.75x–2.0x Speed · Offline Playback',
    highlights: [
      {
        indexLabel: '01',
        heading: 'Tap Play on Any Content Block',
        detail:
          'Inside Books & Structures or the Reader, press Play next to an overview, definition, explanation, or full article.',
      },
      {
        indexLabel: '02',
        heading: 'Automatic Language Alignment',
        detail:
          'Switching a book to Telugu, Hindi, Kannada, Tamil, or Malayalam automatically loads that edition’s native voice files.',
      },
      {
        indexLabel: '03',
        heading: 'Control Speed & Offline Vault',
        detail:
          'Use the persistent bottom audio bar to scrub, change speed (0.75x to 2x), or stream directly from offline cache.',
      },
    ],
    actionLabel: 'Play Sample Narration',
    actionKind: 'play-manual-audio',
  },
];

export function clampTourStepIndex(index: number, totalSteps = WELCOME_TOUR_STEPS.length): number {
  if (!Number.isFinite(index) || totalSteps <= 0) return 0;
  return Math.max(0, Math.min(Math.trunc(index), totalSteps - 1));
}

export function getNextTourStepIndex(currentIndex: number, totalSteps = WELCOME_TOUR_STEPS.length): number {
  return clampTourStepIndex(currentIndex + 1, totalSteps);
}

export function getPrevTourStepIndex(currentIndex: number, totalSteps = WELCOME_TOUR_STEPS.length): number {
  return clampTourStepIndex(currentIndex - 1, totalSteps);
}

function resolveBrowserStorage(customStorage?: TourStorageLike | null): TourStorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasCompletedWelcomeTour(customStorage?: TourStorageLike | null): boolean {
  const storage = resolveBrowserStorage(customStorage);
  if (!storage) return false;
  try {
    return storage.getItem(WELCOME_TOUR_STORAGE_KEY) === 'completed';
  } catch {
    return false;
  }
}

export function markWelcomeTourCompleted(customStorage?: TourStorageLike | null): void {
  const storage = resolveBrowserStorage(customStorage);
  if (!storage) return;
  try {
    storage.setItem(WELCOME_TOUR_STORAGE_KEY, 'completed');
  } catch {
    // Ignore storage quota errors
  }
}

export function resetWelcomeTourCompletion(customStorage?: TourStorageLike | null): void {
  const storage = resolveBrowserStorage(customStorage);
  if (!storage) return;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(WELCOME_TOUR_STORAGE_KEY);
    } else {
      storage.setItem(WELCOME_TOUR_STORAGE_KEY, '');
    }
  } catch {
    // Ignore storage errors
  }
}
