import type { VoiceSearchResultItem } from './appVoiceSearch';

/**
 * Advances a typewriter reveal index by one visible character at a time.
 * Keeps UTF-16 surrogate pairs intact (e.g. emojis) and steps smoothly over
 * markdown bold delimiters (`**`) so raw asterisks do not flash while typing.
 */
export function computeNextCharStep(currentLength: number, fullText: string): number {
  const total = fullText.length;
  if (total === 0 || currentLength >= total) return total;

  let next = currentLength;

  // Step cleanly past markdown bold markers so the next visible character appears immediately
  while (next + 1 < total && fullText[next] === '*' && fullText[next + 1] === '*') {
    next += 2;
  }

  if (next >= total) return total;

  // Advance by 1 full Unicode code point (handles surrogate pairs cleanly)
  const code = fullText.charCodeAt(next);
  if (code >= 0xd800 && code <= 0xdbff && next + 1 < total) {
    next += 2;
  } else {
    next += 1;
  }

  // If the character just typed is immediately followed by a closing `**`, consume it seamlessly
  if (next + 1 < total && fullText[next] === '*' && fullText[next + 1] === '*') {
    const preceding = fullText.slice(0, next);
    const openCount = (preceding.match(/\*\*/g) ?? []).length;
    if (openCount % 2 === 1) {
      next += 2;
    }
  }

  return Math.min(total, next);
}

/**
 * Computes a tactile, real-time delay (in ms) after typing a character so responses
 * feel intelligently composed character-by-character with brief natural pauses at punctuation.
 */
export function computeCharTypewriterDelayMs(char: string, totalLength: number): number {
  const base = totalLength > 700 ? 9 : totalLength > 360 ? 12 : 16;
  if (!char) return base;
  if (char === '\n') return base + 42;
  if (char === '.' || char === '!' || char === '?') return base + 36;
  if (char === ',' || char === ';' || char === ':') return base + 18;
  return base;
}

/**
 * Computes symmetric, center-weighted Gemini-inspired waveform bar scales in [0.2, 1.0].
 * Reacts organically to live microphone RMS level and harmonic phase.
 */
export function computeWaveformBarScales(
  level: number,
  phase: number,
  barCount = 9
): number[] {
  const count = Math.max(3, Math.floor(barCount));
  const clampedLevel = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
  const center = (count - 1) / 2;
  const scales: number[] = [];

  for (let i = 0; i < count; i += 1) {
    const distanceRatio = center === 0 ? 0 : Math.abs(i - center) / center;
    // Center bars naturally crest higher than edge bars (classic Gemini symmetric profile)
    const envelope = 1 - distanceRatio * 0.56;
    const wave =
      0.5 +
      0.34 * Math.sin(phase * 1.35 + i * 0.85) +
      0.16 * Math.cos(phase * 2.1 - i * 0.55);
    // Boost height dynamically when real microphone amplitude is detected
    const energy = 0.28 + clampedLevel * 0.72;
    const raw = (0.18 + wave * 0.82 * energy) * envelope;
    const bounded = Math.min(1, Math.max(0.2, Number(raw.toFixed(3))));
    scales.push(bounded);
  }

  return scales;
}

/**
 * Advances a typewriter reveal index along natural word boundaries (legacy helper).
 */
export function computeNextTypedLength(
  currentLength: number,
  fullText: string,
  baseStep = 6
): number {
  const total = fullText.length;
  if (total === 0 || currentLength >= total) return total;

  // Adapt speed slightly for longer responses so reading stays brisk and fluid
  const adaptiveStep =
    total > 900 ? Math.max(baseStep, 18) : total > 400 ? Math.max(baseStep, 11) : Math.max(1, baseStep);

  const tentative = Math.min(total, currentLength + adaptiveStep);
  if (tentative >= total) return total;

  // Snap forward a few characters to the nearest whitespace/punctuation boundary if very close
  const lookaheadLimit = Math.min(total, tentative + 8);
  for (let i = tentative; i < lookaheadLimit; i += 1) {
    const ch = fullText[i];
    if (ch === ' ' || ch === '\n' || ch === '.' || ch === ',' || ch === ';' || ch === ':') {
      return i + 1;
    }
  }

  return tentative;
}

/**
 * Removes lightweight Markdown syntax so Web Speech API narration sounds natural.
 */
export function stripMarkdownForSpeech(markdownText: string): string {
  return markdownText
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface FormattedTextSegment {
  text: string;
  bold: boolean;
}

/**
 * Safely splits a line of text into plain and **bold** spans without raw HTML injection.
 * When `isStreaming` is true, an unclosed trailing `**bold` span renders cleanly as bold
 * so raw asterisks do not flicker during character-by-character typing.
 */
export function parseInlineBoldSegments(
  line: string,
  isStreaming = false
): FormattedTextSegment[] {
  if (!line) return [];
  const segments: FormattedTextSegment[] = [];
  const regex = /\*\*([^*]+)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = regex.exec(line);

  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: line.slice(lastIndex, match.index), bold: false });
    }
    if (match[1]) {
      segments.push({ text: match[1], bold: true });
    }
    lastIndex = match.index + match[0].length;
    match = regex.exec(line);
  }

  if (lastIndex < line.length) {
    const tail = line.slice(lastIndex);
    if (isStreaming && tail.includes('**')) {
      const markerIdx = tail.indexOf('**');
      if (markerIdx > 0) {
        segments.push({ text: tail.slice(0, markerIdx), bold: false });
      }
      const boldRemainder = tail.slice(markerIdx + 2).replace(/\*+$/, '');
      if (boldRemainder) {
        segments.push({ text: boldRemainder, bold: true });
      }
    } else {
      segments.push({ text: tail, bold: false });
    }
  }

  return segments;
}

/**
 * Generates concise, context-aware follow-up questions based on fetched in-app records.
 */
export function buildFollowUpSuggestions(
  query: string,
  results: VoiceSearchResultItem[]
): string[] {
  const suggestions: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (prompt: string) => {
    const normalized = prompt.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    suggestions.push(prompt.trim());
  };

  const firstCaseLaw = results.find((r) => r.kind === 'case_law');
  const firstArticle = results.find((r) => r.kind === 'article');
  const firstBook = results.find((r) => r.kind === 'book' || r.kind === 'ott_book');

  if (firstArticle) {
    pushUnique(`Explain key landmark cases linked to ${firstArticle.title}`);
  }
  if (firstCaseLaw) {
    pushUnique(`Summarize the constitutional doctrine from ${firstCaseLaw.title}`);
  }
  if (firstBook && suggestions.length < 2) {
    pushUnique(`What are the main chapters in ${firstBook.title}?`);
  }

  const lowerQ = query.toLowerCase();
  if (!lowerQ.includes('article 32') && suggestions.length < 3) {
    pushUnique('Explain Article 32 & constitutional remedies');
  }
  if (!lowerQ.includes('books') && suggestions.length < 3) {
    pushUnique('List all available books in the library');
  }

  return suggestions.slice(0, 3);
}
