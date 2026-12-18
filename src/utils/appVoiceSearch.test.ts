import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_LAW_BOOKS } from '../data/booksData.ts';
import type { StudyPlanRecord } from '../types/backend.ts';
import {
  extractVoiceSearchTerms,
  isListAvailableBooksIntent,
  searchAppCatalog,
} from './appVoiceSearch.ts';

const MOCK_PLAN: StudyPlanRecord = {
  id: 'plan-landmark-cases',
  slug: 'landmark-cases',
  title: 'Landmark Constitutional Case Laws',
  subtitle: 'Essential Supreme Court Judgments',
  description: 'Explore Basic Structure doctrine and Fundamental Rights judgments.',
  categoryIds: ['cat-case-laws'],
  subCategoryIds: ['sub-basic-structure'],
  durationDays: 7,
  hasVideo: false,
  hasAudio: true,
  authorName: 'Constitutional Research Desk',
  authorRole: 'Legal Editor',
  authorBio: '',
  featuredRank: 1,
  completionCount: 100,
  status: 'published',
  reviewNotes: '',
  reviewedByEmail: '',
  createdByUid: 'admin',
  createdByEmail: 'admin@example.com',
  versionNumber: 1,
  isDeleted: false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  days: [
    {
      id: 'day-1',
      planId: 'plan-landmark-cases',
      dayNumber: 1,
      title: 'Basic Structure Doctrine',
      subtitle: 'Kesavananda Bharati (1973)',
      commentaryText: '',
      videoDurationSec: 0,
      authorNote: '',
      estimatedMinutes: 10,
      versionNumber: 1,
      isDeleted: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      items: [
        {
          id: 'item-kb',
          planDayId: 'day-1',
          planId: 'plan-landmark-cases',
          itemOrder: 1,
          itemType: 'case_law',
          title: 'Kesavananda Bharati Case',
          subtitle: '13-Judge Bench Landmark Judgment',
          bookId: INITIAL_LAW_BOOKS[0].id,
          chapterId: INITIAL_LAW_BOOKS[0].chapters[0].id,
          clauseId: INITIAL_LAW_BOOKS[0].chapters[0].clauses[0].id,
          articleRef: 'Article 368',
          caseName: 'Kesavananda Bharati v. State of Kerala (1973)',
          legalSections: 'Article 368 · Basic Structure',
          previousContext: '',
          legalIssues: 'Can Parliament amend the basic structure of the Constitution?',
          resolution: 'Parliament may amend the Constitution but cannot destroy its Basic Structure.',
          readingText: 'Landmark 13-judge Supreme Court verdict establishing Basic Structure.',
          durationMinutes: 8,
          isDeleted: false,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
    },
  ],
};

test('isListAvailableBooksIntent detects natural spoken book listing queries', () => {
  assert.equal(isListAvailableBooksIntent('What books are available in the app?'), true);
  assert.equal(isListAvailableBooksIntent('show all available books'), true);
  assert.equal(isListAvailableBooksIntent('Find Article 21'), false);
});

test('extractVoiceSearchTerms strips conversational filler words and extracts article tokens', () => {
  const parsed = extractVoiceSearchTerms('Can you please find Article 21 in the Constitution?');
  assert.equal(parsed.articleNumberToken, 'article 21');
  assert.ok(parsed.tokens.includes('article'));
  assert.ok(parsed.tokens.includes('21'));
  assert.ok(!parsed.tokens.includes('please'));
});

test('searchAppCatalog returns all available books for listing queries', () => {
  const results = searchAppCatalog('What books are available?', {
    books: INITIAL_LAW_BOOKS,
    plans: [MOCK_PLAN],
    limit: 10,
  });
  assert.ok(results.length >= 3);
  assert.equal(results[0].kind, 'book');
  assert.ok(results[0].bookId);
  assert.ok(results[0].chapterId);
});

test('searchAppCatalog finds exact Article 21 with bookId, chapterId, and clauseId for Read & Listen', () => {
  const results = searchAppCatalog('Open Article 21 right to life', {
    books: INITIAL_LAW_BOOKS,
    plans: [MOCK_PLAN],
  });
  assert.ok(results.length > 0);
  const top = results[0];
  assert.equal(top.kind, 'article');
  assert.match(top.title, /Article 21/i);
  assert.ok(top.bookId);
  assert.ok(top.chapterId);
  assert.ok(top.clauseId);
  assert.equal(typeof top.clauseIndex, 'number');
});

test('searchAppCatalog fetches Case Law items with linked reader and plan metadata', () => {
  const results = searchAppCatalog('Tell me about Kesavananda Bharati case law', {
    books: INITIAL_LAW_BOOKS,
    plans: [MOCK_PLAN],
  });
  assert.ok(results.length > 0);
  const caseMatch = results.find((item) => item.kind === 'case_law');
  assert.ok(caseMatch, 'Expected a case_law result');
  assert.match(caseMatch.title, /Kesavananda Bharati/i);
  assert.equal(caseMatch.planId, 'plan-landmark-cases');
  assert.equal(caseMatch.bookId, INITIAL_LAW_BOOKS[0].id);
});
