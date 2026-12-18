import assert from 'node:assert/strict';
import test from 'node:test';
import type { Chapter } from '../types/library';
import {
  AVERAGE_READING_SPEED_WPM,
  calculateReadingTimeMinutes,
  countWords,
  estimateChapterReadingTime,
  estimateOttChapterReadingTime,
  formatTimeToReadLabel,
  type OttChapterWithUnits,
} from './readingTime';

test('countWords accurately counts whitespace-delimited words including Unicode scripts', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords('   \n\t  '), 0);
  assert.equal(countWords('Article 14 guarantees equality before the law.'), 7);
  assert.equal(countWords('  భారత రాజ్యాంగం   ప్రాథమిక   హక్కులు  '), 4);
});

test('calculateReadingTimeMinutes uses 200 WPM average speed and rounds up to whole minutes', () => {
  assert.equal(AVERAGE_READING_SPEED_WPM, 200);
  assert.equal(calculateReadingTimeMinutes(0), 0);
  assert.equal(calculateReadingTimeMinutes(1), 1);
  assert.equal(calculateReadingTimeMinutes(200), 1);
  assert.equal(calculateReadingTimeMinutes(201), 2);
  assert.equal(calculateReadingTimeMinutes(600), 3);
  assert.equal(calculateReadingTimeMinutes(605), 4);
});

test('formatTimeToReadLabel produces clean Time to read copy', () => {
  assert.equal(formatTimeToReadLabel(1), 'Time to read: 1 min');
  assert.equal(formatTimeToReadLabel(5), 'Time to read: 5 min');
});

test('estimateChapterReadingTime sums localized chapter and clause words at 200 WPM', () => {
  const words180 = Array.from({ length: 180 }, (_, i) => `word${i}`).join(' ');
  const words250 = Array.from({ length: 250 }, (_, i) => `clause${i}`).join(' ');

  const chapter: Chapter = {
    id: 'ch-test',
    number: 'Chapter 1',
    title: { en: 'Fundamental Rights' },
    summary: { en: words180 },
    estimatedMinutes: 9,
    clauses: [
      {
        id: 'cl-1',
        number: 'Article 14',
        principle: { en: 'Equality before law' },
        text: { en: words250 },
        explanation: { en: 'Clear plain-language meaning.' },
        realWorldExample: { en: 'Applies equally to all citizens.' },
      },
    ],
  };

  const result = estimateChapterReadingTime(chapter, 'en');
  assert.ok(result.wordCount > 430);
  assert.equal(result.minutes, 3);
  assert.equal(result.label, 'Time to read: 3 min');
});

test('estimateOttChapterReadingTime sums OTT chapter overview and child units at 200 WPM', () => {
  const words220 = Array.from({ length: 220 }, (_, i) => `term${i}`).join(' ');
  const ottChapter: OttChapterWithUnits = {
    id: 'ott-ch-1',
    editionId: 'ed-1',
    chapterOrder: 1,
    chapterNumber: 'Part III',
    title: 'Fundamental Rights',
    overviewDefinition: words220,
    estimatedMinutes: 10,
    versionNumber: 1,
    isDeleted: false,
    createdAt: '2026-11-25T00:00:00Z',
    updatedAt: '2026-11-25T00:00:00Z',
    units: [
      {
        id: 'u-1',
        editionId: 'ed-1',
        chapterId: 'ott-ch-1',
        unitType: 'article',
        unitOrder: 1,
        unitNumber: 'Article 21',
        title: 'Right to Life',
        definition: words220,
        purposeBackground: 'Constitutional liberty.',
        deepExplanation: 'Protects dignity.',
        practicalExamples: 'Privacy and clean air.',
        audioDurationSec: 60,
        versionNumber: 1,
        isDeleted: false,
        createdAt: '2026-11-25T00:00:00Z',
        updatedAt: '2026-11-25T00:00:00Z',
      },
    ],
  };

  const result = estimateOttChapterReadingTime(ottChapter);
  assert.ok(result.wordCount >= 440);
  assert.equal(result.minutes, 3);
  assert.equal(result.label, 'Time to read: 3 min');
});
