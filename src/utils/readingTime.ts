import type { Chapter, LanguageCode } from '../types/library';
import type { OttEditionDetailTree } from '../types/ott';
import { getLocalizedText } from './libraryLogic';

export type OttChapterWithUnits = OttEditionDetailTree['chapters'][number];

export const AVERAGE_READING_SPEED_WPM = 200;

export interface ReadingTimeEstimate {
  wordCount: number;
  minutes: number;
  label: string;
}

/**
 * Counts whitespace-separated words across Latin and non-Latin Unicode scripts.
 */
export function countWords(text: string | undefined | null): number {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

/**
 * Estimates reading time in whole minutes at an average speed of 200 WPM.
 * Any non-empty passage takes at least 1 minute to read; empty passages return 0.
 */
export function calculateReadingTimeMinutes(
  wordCount: number,
  wordsPerMinute: number = AVERAGE_READING_SPEED_WPM
): number {
  if (!Number.isFinite(wordCount) || wordCount <= 0) return 0;
  const safeWpm = Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : AVERAGE_READING_SPEED_WPM;
  return Math.max(1, Math.ceil(wordCount / safeWpm));
}

export function formatTimeToReadLabel(minutes: number): string {
  const safeMinutes = Math.max(1, Math.round(minutes || 0));
  return `Time to read: ${safeMinutes} min`;
}

/**
 * Computes estimated time to read for a Library/Reader Chapter based on its
 * localized title, summary, and clauses (principle, text, explanation, example).
 */
export function estimateChapterReadingTime(
  chapter: Chapter,
  language: LanguageCode,
  wordsPerMinute: number = AVERAGE_READING_SPEED_WPM
): ReadingTimeEstimate {
  const parts: string[] = [
    getLocalizedText(chapter.title, language),
    getLocalizedText(chapter.summary, language),
  ];

  for (const clause of chapter.clauses) {
    parts.push(
      getLocalizedText(clause.principle, language),
      getLocalizedText(clause.text, language),
      getLocalizedText(clause.explanation, language),
      getLocalizedText(clause.realWorldExample, language)
    );
  }

  const wordCount = parts.reduce((sum, segment) => sum + countWords(segment), 0);
  const minutes = Math.max(1, calculateReadingTimeMinutes(wordCount, wordsPerMinute));
  return {
    wordCount,
    minutes,
    label: formatTimeToReadLabel(minutes),
  };
}

/**
 * Computes estimated time to read for an OTT Books & Structures chapter
 * across its title, overview definition, and all child articles/sections/topics.
 */
export function estimateOttChapterReadingTime(
  chapter: OttChapterWithUnits,
  wordsPerMinute: number = AVERAGE_READING_SPEED_WPM
): ReadingTimeEstimate {
  const parts: string[] = [chapter.title, chapter.overviewDefinition];

  for (const unit of chapter.units) {
    parts.push(
      unit.title,
      unit.definition,
      unit.purposeBackground,
      unit.deepExplanation,
      unit.practicalExamples
    );
  }

  const wordCount = parts.reduce((sum, segment) => sum + countWords(segment), 0);
  const minutes = Math.max(1, calculateReadingTimeMinutes(wordCount, wordsPerMinute));
  return {
    wordCount,
    minutes,
    label: formatTimeToReadLabel(minutes),
  };
}
