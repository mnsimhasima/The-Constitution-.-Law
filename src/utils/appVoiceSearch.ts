import type { StudyPlanRecord } from '../types/backend';
import type { LanguageCode, LawBook } from '../types/library';
import type { OttMasterBookWithEditions } from '../types/ott';
import { getLocalizedText } from './libraryLogic';

export type VoiceSearchResultKind = 'article' | 'book' | 'case_law' | 'plan' | 'ott_book';

export interface VoiceSearchResultItem {
  id: string;
  kind: VoiceSearchResultKind;
  title: string;
  subtitle: string;
  snippet: string;
  badge: string;
  bookId?: string;
  chapterId?: string;
  clauseId?: string;
  clauseIndex?: number;
  masterBookId?: string;
  editionId?: string;
  planId?: string;
  planQuery?: string;
}

export interface AppCatalogSearchSources {
  books: readonly LawBook[];
  plans?: readonly StudyPlanRecord[];
  ottMasterBooks?: readonly OttMasterBookWithEditions[];
  language?: LanguageCode;
  limit?: number;
}

const FILLER_WORDS = new Set([
  'a',
  'about',
  'all',
  'an',
  'and',
  'any',
  'app',
  'application',
  'are',
  'can',
  'could',
  'do',
  'fetch',
  'find',
  'for',
  'from',
  'get',
  'give',
  'have',
  'here',
  'i',
  'in',
  'information',
  'is',
  'it',
  'just',
  'listen',
  'locate',
  'look',
  'me',
  'my',
  'of',
  'on',
  'open',
  'play',
  'please',
  'pull',
  'read',
  'search',
  'show',
  'tell',
  'that',
  'the',
  'there',
  'this',
  'to',
  'up',
  'want',
  'what',
  'where',
  'which',
  'with',
  'would',
  'you',
]);

const LIST_BOOKS_PATTERNS = [
  /\b(available|all|list|show|what|which)\s+(library\s+)?books\b/i,
  /\bbooks\s+(are\s+)?(available|in\s+the\s+app|in\s+library)\b/i,
  /\blist\s+all\s+books\b/i,
];

const LIST_PLANS_PATTERNS = [
  /\b(available|all|list|show|what)\s+(study\s+)?plans\b/i,
  /\bplans\s+(are\s+)?available\b/i,
];

export function isListAvailableBooksIntent(rawQuery: string): boolean {
  const clean = rawQuery.trim();
  if (!clean) return false;
  return LIST_BOOKS_PATTERNS.some((pattern) => pattern.test(clean));
}

export function isListStudyPlansIntent(rawQuery: string): boolean {
  const clean = rawQuery.trim();
  if (!clean) return false;
  return LIST_PLANS_PATTERNS.some((pattern) => pattern.test(clean));
}

export function extractVoiceSearchTerms(rawQuery: string): {
  normalized: string;
  articleNumberToken: string | null;
  tokens: string[];
} {
  const normalized = rawQuery
    .toLowerCase()
    .replace(/[?!.,;:"'()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const articleMatch = normalized.match(
    /\b(?:article|section|clause|part|amendment)\s+([0-9]+[a-z]?)\b/i
  );
  const articleNumberToken = articleMatch
    ? `${articleMatch[0].toLowerCase()}`
    : null;

  const rawTokens = normalized.split(' ').filter(Boolean);
  const meaningful = rawTokens.filter(
    (token) => token.length > 1 && !FILLER_WORDS.has(token)
  );
  const tokens = meaningful.length > 0 ? meaningful : rawTokens;

  return { normalized, articleNumberToken, tokens };
}

function scoreTextMatch(
  haystack: string,
  normalizedQuery: string,
  articleNumberToken: string | null,
  tokens: string[]
): number {
  if (!haystack) return 0;
  const lower = haystack.toLowerCase();
  let score = 0;

  if (articleNumberToken && lower.includes(articleNumberToken)) {
    score += 120;
  }

  if (normalizedQuery.length >= 2 && lower.includes(normalizedQuery)) {
    score += 65;
  }

  let matchedTokenCount = 0;
  for (const token of tokens) {
    if (lower.includes(token)) {
      matchedTokenCount += 1;
      score += /^\d+[a-z]?$/i.test(token) ? 35 : 18;
    }
  }

  if (tokens.length > 1 && matchedTokenCount === tokens.length) {
    score += 40;
  }

  return score;
}

function truncateSnippet(text: string, maxLen = 175): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function searchAppCatalog(
  rawQuery: string,
  sources: AppCatalogSearchSources
): VoiceSearchResultItem[] {
  const language: LanguageCode = sources.language ?? 'en';
  const limit = Math.max(1, Math.min(20, sources.limit ?? 8));
  const books = sources.books.filter((b) => !b.isUserAdded && b.category !== 'custom');
  const plans = (sources.plans ?? []).filter((p) => !p.isDeleted && p.status === 'published');
  const ottMasterBooks = (sources.ottMasterBooks ?? []).filter((b) => !b.isDeleted);

  // 1. Direct "what books are available?" intent
  if (isListAvailableBooksIntent(rawQuery)) {
    const bookItems: VoiceSearchResultItem[] = [];
    const seenTitles = new Set<string>();

    for (const book of books) {
      const firstChapter = book.chapters[0];
      if (!firstChapter) continue;
      const title = getLocalizedText(book.title, language);
      seenTitles.add(title.toLowerCase());
      bookItems.push({
        id: `book:${book.id}`,
        kind: 'book',
        title,
        subtitle: getLocalizedText(book.subtitle, language),
        snippet: truncateSnippet(getLocalizedText(firstChapter.summary, language)),
        badge: `Book · ${book.chapters.length} Chapters`,
        bookId: book.id,
        chapterId: firstChapter.id,
        clauseId: firstChapter.clauses[0]?.id,
        clauseIndex: 0,
      });
    }

    for (const master of ottMasterBooks) {
      const defaultEdition = master.editions?.[0];
      const masterTitle = defaultEdition?.title || master.canonicalTitle;
      if (seenTitles.has(masterTitle.toLowerCase())) continue;
      bookItems.push({
        id: `ott:${master.id}`,
        kind: 'ott_book',
        title: masterTitle,
        subtitle: defaultEdition?.subtitle || `${master.jurisdiction} · ${master.enactmentYear}`,
        snippet: truncateSnippet(
          defaultEdition?.description || `${master.canonicalTitle} (${master.jurisdiction})`
        ),
        badge: `Library Edition · ${master.editions?.length ?? 0} Languages`,
        masterBookId: master.id,
        editionId: defaultEdition?.id,
      });
    }

    return bookItems.slice(0, limit);
  }

  // 2. Direct "what study plans are available?" intent
  if (isListStudyPlansIntent(rawQuery) && plans.length > 0) {
    return plans.slice(0, limit).map((plan) => {
      const firstItem = plan.days[0]?.items[0];
      return {
        id: `plan:${plan.id}`,
        kind: 'plan',
        title: plan.title,
        subtitle: plan.subtitle || `${plan.durationDays}-Day Study Plan`,
        snippet: truncateSnippet(plan.description || plan.subtitle),
        badge: `Study Plan · ${plan.durationDays} Days`,
        planId: plan.id,
        planQuery: plan.title,
        bookId: firstItem?.bookId || undefined,
        chapterId: firstItem?.chapterId || undefined,
        clauseId: firstItem?.clauseId || undefined,
        clauseIndex: 0,
      };
    });
  }

  const { normalized, articleNumberToken, tokens } = extractVoiceSearchTerms(rawQuery);
  if (!normalized) return [];

  interface ScoredResult {
    score: number;
    item: VoiceSearchResultItem;
  }

  const scored: ScoredResult[] = [];
  const seenIds = new Set<string>();

  // A. Search clauses / articles / sections inside all LawBooks
  for (const book of books) {
    const bookTitle = getLocalizedText(book.title, language);
    for (const chapter of book.chapters) {
      const chapterTitle = getLocalizedText(chapter.title, language);
      chapter.clauses.forEach((clause, clauseIndex) => {
        const principle = getLocalizedText(clause.principle, language);
        const clauseText = getLocalizedText(clause.text, language);
        const explanation = getLocalizedText(clause.explanation, language);
        const primaryHaystack = `${clause.number} ${principle} ${clause.principle.en} ${bookTitle} ${book.shortTitle}`;
        const fullHaystack = `${primaryHaystack} ${chapterTitle} ${clauseText} ${clause.text.en} ${explanation}`;

        const primaryScore = scoreTextMatch(
          primaryHaystack,
          normalized,
          articleNumberToken,
          tokens
        );
        const bodyScore = scoreTextMatch(fullHaystack, normalized, articleNumberToken, tokens);
        const totalScore = primaryScore * 1.4 + bodyScore;

        if (totalScore >= 25) {
          const id = `clause:${book.id}:${chapter.id}:${clause.id}`;
          if (!seenIds.has(id)) {
            seenIds.add(id);
            scored.push({
              score: totalScore,
              item: {
                id,
                kind: 'article',
                title: `${clause.number} · ${principle}`,
                subtitle: `${bookTitle} — ${chapterTitle}`,
                snippet: truncateSnippet(clauseText || explanation),
                badge: `${book.shortTitle} · ${clause.number}`,
                bookId: book.id,
                chapterId: chapter.id,
                clauseId: clause.id,
                clauseIndex,
              },
            });
          }
        }
      });
    }

    // B. Search Book-level metadata
    const firstChapter = book.chapters[0];
    const bookSubtitle = getLocalizedText(book.subtitle, language);
    const bookSummary = firstChapter ? getLocalizedText(firstChapter.summary, language) : '';
    const bookHaystack = `${bookTitle} ${book.title.en} ${book.shortTitle} ${bookSubtitle} ${book.jurisdiction} ${book.year} ${bookSummary}`;
    const bookScore = scoreTextMatch(bookHaystack, normalized, articleNumberToken, tokens);
    if (bookScore >= 25 && firstChapter) {
      const id = `book:${book.id}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        scored.push({
          score: bookScore + 10,
          item: {
            id,
            kind: 'book',
            title: bookTitle,
            subtitle: bookSubtitle,
            snippet: truncateSnippet(bookSummary),
            badge: `Book · ${book.jurisdiction} · ${book.chapters.length} Chapters`,
            bookId: book.id,
            chapterId: firstChapter.id,
            clauseId: firstChapter.clauses[0]?.id,
            clauseIndex: 0,
          },
        });
      }
    }
  }

  // C. Search Study Plans & Case Law items
  for (const plan of plans) {
    const planHaystack = `${plan.title} ${plan.subtitle} ${plan.description} ${plan.authorName}`;
    const planScore = scoreTextMatch(planHaystack, normalized, articleNumberToken, tokens);
    if (planScore >= 25) {
      const id = `plan:${plan.id}`;
      const firstItem = plan.days[0]?.items[0];
      if (!seenIds.has(id)) {
        seenIds.add(id);
        scored.push({
          score: planScore,
          item: {
            id,
            kind: 'plan',
            title: plan.title,
            subtitle: plan.subtitle || `${plan.durationDays}-Day Study Plan`,
            snippet: truncateSnippet(plan.description || plan.subtitle),
            badge: `Study Plan · ${plan.durationDays} Days`,
            planId: plan.id,
            planQuery: plan.title,
            bookId: firstItem?.bookId || undefined,
            chapterId: firstItem?.chapterId || undefined,
            clauseId: firstItem?.clauseId || undefined,
            clauseIndex: 0,
          },
        });
      }
    }

    for (const day of plan.days) {
      for (const item of day.items) {
        if (item.isDeleted) continue;
        const itemHaystack = `${item.title} ${item.subtitle} ${item.caseName} ${item.articleRef} ${item.legalSections} ${item.legalIssues} ${item.resolution} ${item.readingText}`;
        const itemScore = scoreTextMatch(itemHaystack, normalized, articleNumberToken, tokens);
        if (itemScore >= 28) {
          const isCaseLaw = item.itemType === 'case_law' || Boolean(item.caseName?.trim());
          const id = `plan-item:${plan.id}:${item.id}`;
          if (!seenIds.has(id)) {
            seenIds.add(id);
            const linkedBook = books.find((b) => b.id === item.bookId);
            const linkedChapter = linkedBook?.chapters.find((c) => c.id === item.chapterId);
            const linkedClauseIdx = Math.max(
              0,
              linkedChapter?.clauses.findIndex((cl) => cl.id === item.clauseId) ?? 0
            );
            scored.push({
              score: itemScore + (isCaseLaw ? 18 : 6),
              item: {
                id,
                kind: isCaseLaw ? 'case_law' : 'article',
                title: item.caseName?.trim() || item.title,
                subtitle: `${plan.title} · Day ${day.dayNumber}${item.articleRef ? ` · ${item.articleRef}` : ''}`,
                snippet: truncateSnippet(
                  item.resolution || item.readingText || item.legalIssues || item.subtitle
                ),
                badge: isCaseLaw
                  ? `Case Law${item.legalSections ? ` · ${item.legalSections}` : ''}`
                  : `${item.articleRef || 'Study Reading'}`,
                planId: plan.id,
                planQuery: item.caseName?.trim() || item.title,
                bookId: linkedBook ? linkedBook.id : undefined,
                chapterId: linkedChapter ? linkedChapter.id : undefined,
                clauseId: linkedChapter?.clauses[linkedClauseIdx]?.id,
                clauseIndex: linkedChapter ? linkedClauseIdx : undefined,
              },
            });
          }
        }
      }
    }
  }

  // D. Search Books & Structures OTT Master Books
  for (const master of ottMasterBooks) {
    const defaultEdition = master.editions?.[0];
    const masterTitle = defaultEdition?.title || master.canonicalTitle;
    const masterSubtitle =
      defaultEdition?.subtitle || `${master.jurisdiction} · ${master.enactmentYear}`;
    const masterDescription = defaultEdition?.description || '';
    const masterHaystack = `${master.canonicalTitle} ${masterTitle} ${masterSubtitle} ${masterDescription} ${master.jurisdiction} ${master.enactmentYear}`;
    const masterScore = scoreTextMatch(masterHaystack, normalized, articleNumberToken, tokens);
    if (masterScore >= 25) {
      const id = `ott:${master.id}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        scored.push({
          score: masterScore,
          item: {
            id,
            kind: 'ott_book',
            title: masterTitle,
            subtitle: masterSubtitle,
            snippet: truncateSnippet(masterDescription || masterSubtitle),
            badge: `Library Edition · ${master.editions?.length ?? 0} Languages`,
            masterBookId: master.id,
            editionId: defaultEdition?.id,
          },
        });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.item);
}
