import { buildSeededGlossaryForMasterBook } from '../server/ottGlossarySeed.ts';
import { createSeededOttCatalogData, type OttSeedCatalogData } from '../server/ottSeedData.ts';
import type {
  OttEditionDetailTree,
  OttEditionSummary,
  OttMasterBook,
  OttMasterBookGlossaryResponse,
  OttMasterBookWithEditions,
} from '../types/ott.ts';
import type { OfflineEditionPackage } from './ottOfflineVault.ts';

let cachedSeedData: OttSeedCatalogData | null = null;

function getSeedData(): OttSeedCatalogData {
  if (!cachedSeedData) {
    cachedSeedData = createSeededOttCatalogData();
  }
  return cachedSeedData;
}

const COVER_IMAGE_ALIAS_MAP: Record<string, string> = {
  '/src/assets/images/cover_india_constitution_1795263696619.jpg':
    '/src/assets/images/cover_india_constitution_1795262284980.jpg',
  '/src/assets/images/cover_ambedkar_history_1795263695462.jpg':
    '/src/assets/images/cover_ambedkar_history_1795263695726.jpg',
  '/src/assets/images/cover_us_constitution_1795263695663.jpg':
    '/src/assets/images/cover_us_constitution_1795262285100.jpg',
  '/src/assets/images/cover_human_rights_1795263695125.jpg':
    '/src/assets/images/cover_human_rights_1795262285747.jpg',
};

function normalizeMasterBookCover(book: OttMasterBook): OttMasterBook {
  if (!book.coverImageUrl) return book;
  const mapped = COVER_IMAGE_ALIAS_MAP[book.coverImageUrl];
  if (!mapped) return book;
  return { ...book, coverImageUrl: mapped };
}

function buildEditionSummary(
  editionId: string,
  data: OttSeedCatalogData
): OttEditionSummary | null {
  const edition = data.editions.find((e) => e.id === editionId && !e.isDeleted);
  if (!edition) return null;
  const chapters = data.chapters.filter((c) => c.editionId === edition.id && !c.isDeleted);
  const units = data.units.filter((u) => u.editionId === edition.id && !u.isDeleted);
  return {
    ...edition,
    chapterCount: chapters.length,
    unitCount: units.length,
  };
}

/**
 * Returns the complete bundled OTT Master Books catalog (Constitution of India,
 * Directive Principles & Fundamental Duties, RTI Act, Consumer Protection Law,
 * Dr. B. R. Ambedkar Biography, etc.) with all multilingual editions, ready to render
 * immediately inside the standalone Android APK without requiring network access.
 */
export function getBundledMasterBooksWithEditions(): OttMasterBookWithEditions[] {
  const data = getSeedData();
  return data.masterBooks
    .filter((mb) => !mb.isDeleted)
    .map((mb) => {
      const editions = data.editions
        .filter((ed) => ed.masterBookId === mb.id && !ed.isDeleted)
        .map((ed) => buildEditionSummary(ed.id, data))
        .filter((summary): summary is OttEditionSummary => summary !== null);

      return {
        ...normalizeMasterBookCover(mb),
        editions,
      };
    })
    .filter((mb) => mb.editions.length > 0);
}

/**
 * Builds a complete OttEditionDetailTree directly from the bundled seed catalog
 * when the remote Books & Structures API is unreachable (e.g., offline or inside APK).
 */
export function getBundledEditionDetailTree(editionId: string): OttEditionDetailTree | null {
  const data = getSeedData();
  const edition = data.editions.find((e) => e.id === editionId && !e.isDeleted);
  if (!edition) return null;

  const masterBook = data.masterBooks.find((m) => m.id === edition.masterBookId && !m.isDeleted);
  if (!masterBook) return null;

  const siblingEditions = data.editions
    .filter((e) => e.masterBookId === masterBook.id && !e.isDeleted)
    .map((e) => buildEditionSummary(e.id, data))
    .filter((summary): summary is OttEditionSummary => summary !== null);

  const chapters = data.chapters
    .filter((c) => c.editionId === edition.id && !c.isDeleted)
    .sort((a, b) => a.chapterOrder - b.chapterOrder)
    .map((ch) => ({
      ...ch,
      units: data.units
        .filter((u) => u.chapterId === ch.id && !u.isDeleted)
        .sort((a, b) => a.unitOrder - b.unitOrder),
    }));

  return {
    masterBook: normalizeMasterBookCover(masterBook),
    edition,
    siblingEditions,
    chapters,
  };
}

/**
 * Merges locally downloaded IndexedDB edition packages on top of the full bundled
 * Master Books catalog so the Library view always shows all books & editions offline.
 */
export function buildMasterBooksFallbackCatalog(
  offlinePackages: readonly OfflineEditionPackage[]
): OttMasterBookWithEditions[] {
  const bundled = getBundledMasterBooksWithEditions();
  const masterMap = new Map<string, OttMasterBookWithEditions>();

  for (const mb of bundled) {
    masterMap.set(mb.id, {
      ...mb,
      editions: [...mb.editions],
    });
  }

  for (const pkg of offlinePackages) {
    const summary: OttEditionSummary = {
      ...pkg.edition,
      chapterCount: pkg.chapters.length,
      unitCount: pkg.units.length,
    };
    const existing = masterMap.get(pkg.masterBook.id);
    if (existing) {
      const idx = existing.editions.findIndex((e) => e.id === summary.id);
      if (idx >= 0) {
        existing.editions[idx] = summary;
      } else {
        existing.editions.push(summary);
      }
    } else {
      masterMap.set(pkg.masterBook.id, {
        ...normalizeMasterBookCover(pkg.masterBook),
        editions: [summary],
      });
    }
  }

  return Array.from(masterMap.values());
}

/**
 * Resolves bundled legal glossary definitions for ReaderView when the backend glossary
 * endpoint is unreachable inside the standalone Android APK.
 */
export function getBundledGlossaryForBook(
  bookId: string,
  bookTitle = ''
): OttMasterBookGlossaryResponse {
  const data = getSeedData();
  const needleId = bookId.trim().toLowerCase();
  const needleTitle = bookTitle.trim().toLowerCase();

  const matchedMaster =
    data.masterBooks.find(
      (m) =>
        !m.isDeleted &&
        (m.id.toLowerCase() === needleId ||
          m.slug.toLowerCase() === needleId ||
          (needleId.includes('constitution-india') && m.id === 'mb-constitution-india') ||
          (needleId.includes('ambedkar') && m.bookType === 'biography') ||
          (needleId.includes('rti') && m.id === 'mb-rti-act-2005') ||
          (needleId.includes('consumer') && m.id === 'mb-consumer-protection-law') ||
          (needleTitle.length > 0 &&
            (m.canonicalTitle.toLowerCase().includes(needleTitle) ||
              needleTitle.includes(m.canonicalTitle.toLowerCase()))))
    ) ?? data.masterBooks[0];

  const serverTime = new Date().toISOString();
  const masterBooksCount = data.masterBooks.filter((m) => !m.isDeleted).length;

  if (!matchedMaster) {
    return { matchedMasterBook: null, terms: [], masterBooksCount, serverTime };
  }

  const terms = buildSeededGlossaryForMasterBook(matchedMaster);
  return {
    matchedMasterBook: {
      id: matchedMaster.id,
      slug: matchedMaster.slug,
      canonicalTitle: matchedMaster.canonicalTitle,
      jurisdiction: matchedMaster.jurisdiction,
      enactmentYear: matchedMaster.enactmentYear,
      bookType: matchedMaster.bookType,
    },
    terms,
    masterBooksCount,
    serverTime,
  };
}

/**
 * Pure browser PCM WAV synthesizer (zero Node Buffer dependencies) used as a resilient
 * on-device audio fallback for seeded `/api/books-structures/audio/synth-*` tracks when
 * running offline or inside a standalone Android APK.
 */
export function synthesizeBrowserWavBlob(seedKey: string, durationSec = 2.2): Blob {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const clampedDuration = Math.min(5, Math.max(1.2, durationSec));
  const numSamples = Math.floor(sampleRate * clampedDuration);
  const dataByteLength = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i += 1) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const baseNotes = [261.63, 293.66, 329.63, 349.23, 392.0, 440.0];
  const f1 = baseNotes[Math.abs(hash) % baseNotes.length];
  const f2 = f1 * 1.25;
  const f3 = f1 * 1.5;

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.08);
    const release = Math.min(1, (clampedDuration - t) / 0.35);
    const envelope = Math.max(0, Math.min(attack, release)) * 0.24;
    const wave =
      0.55 * Math.sin(2 * Math.PI * f1 * t) +
      0.28 * Math.sin(2 * Math.PI * f2 * t) +
      0.17 * Math.sin(2 * Math.PI * f3 * t);
    const sample = Math.max(-1, Math.min(1, wave * envelope));
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
