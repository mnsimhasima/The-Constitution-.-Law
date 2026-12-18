import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFollowUpSuggestions,
  computeCharTypewriterDelayMs,
  computeNextCharStep,
  computeNextTypedLength,
  computeWaveformBarScales,
  parseInlineBoldSegments,
  stripMarkdownForSpeech,
} from './assistantStream';

test('computeNextCharStep advances strictly character by character and handles bold markers cleanly', () => {
  const plain = 'Hello';
  assert.equal(computeNextCharStep(0, plain), 1);
  assert.equal(computeNextCharStep(1, plain), 2);
  assert.equal(computeNextCharStep(4, plain), 5);
  assert.equal(computeNextCharStep(5, plain), 5);

  // Markdown bold delimiters do not stall or flash as raw asterisks
  const md = '**Art** 21';
  const step1 = computeNextCharStep(0, md); // skips opening ** and types 'A'
  assert.equal(md.slice(0, step1), '**A');
  const step2 = computeNextCharStep(step1, md);
  assert.equal(md.slice(0, step2), '**Ar');
  const step3 = computeNextCharStep(step2, md); // types 't' and consumes closing **
  assert.equal(md.slice(0, step3), '**Art**');
});

test('computeCharTypewriterDelayMs pauses subtly on punctuation and speeds up on long text', () => {
  const normalShort = computeCharTypewriterDelayMs('a', 120);
  const commaShort = computeCharTypewriterDelayMs(',', 120);
  const periodShort = computeCharTypewriterDelayMs('.', 120);
  const normalLong = computeCharTypewriterDelayMs('a', 900);

  assert.ok(normalShort > 0 && normalShort <= 24);
  assert.ok(commaShort > normalShort);
  assert.ok(periodShort > commaShort);
  assert.ok(normalLong < normalShort);
});

test('computeWaveformBarScales returns symmetric bounded scales that respond to audio input level', () => {
  const quiet = computeWaveformBarScales(0, 0.5, 9);
  const loud = computeWaveformBarScales(0.85, 0.5, 9);

  assert.equal(quiet.length, 9);
  assert.equal(loud.length, 9);
  for (let i = 0; i < 9; i += 1) {
    assert.ok(quiet[i] >= 0.2 && quiet[i] <= 1);
    assert.ok(loud[i] >= 0.2 && loud[i] <= 1);
  }
  const quietAvg = quiet.reduce((a, b) => a + b, 0) / quiet.length;
  const loudAvg = loud.reduce((a, b) => a + b, 0) / loud.length;
  assert.ok(loudAvg > quietAvg);
});

test('computeNextTypedLength progresses smoothly and snaps cleanly to word boundaries', () => {
  const text = 'Article 21 guarantees protection of life and personal liberty.';
  const step1 = computeNextTypedLength(0, text, 6);
  assert.ok(step1 > 0 && step1 <= text.length);
  // Should end on a space/punctuation or end of string when within lookahead
  assert.equal(text[step1 - 1], ' ');

  // Advances until full text is reached
  let cursor = 0;
  let ticks = 0;
  while (cursor < text.length && ticks < 100) {
    cursor = computeNextTypedLength(cursor, text, 6);
    ticks += 1;
  }
  assert.equal(cursor, text.length);
  assert.ok(ticks > 1 && ticks < 25);
});

test('computeNextTypedLength speeds up adaptively for long answers', () => {
  const longText = 'Constitutional morality is foundational to democratic governance. '.repeat(20);
  const next = computeNextTypedLength(0, longText, 5);
  assert.ok(next >= 18);
});

test('stripMarkdownForSpeech removes markdown syntax cleanly for speech output', () => {
  const md = '### **Article 21**\n- Protects *life* and `personal liberty` in [India](https://example.com).';
  assert.equal(
    stripMarkdownForSpeech(md),
    'Article 21 Protects life and personal liberty in India.'
  );
});

test('parseInlineBoldSegments extracts bold and plain segments safely including mid-stream bold', () => {
  const segments = parseInlineBoldSegments('See **Article 21** and **Maneka Gandhi** case.');
  assert.deepEqual(segments, [
    { text: 'See ', bold: false },
    { text: 'Article 21', bold: true },
    { text: ' and ', bold: false },
    { text: 'Maneka Gandhi', bold: true },
    { text: ' case.', bold: false },
  ]);

  const streamingSegments = parseInlineBoldSegments('See **Artic', true);
  assert.deepEqual(streamingSegments, [
    { text: 'See ', bold: false },
    { text: 'Artic', bold: true },
  ]);
});

test('buildFollowUpSuggestions creates contextual follow-ups from matched app records', () => {
  const followUps = buildFollowUpSuggestions('Find Article 21', [
    {
      id: 'clause-21',
      kind: 'article',
      title: 'Article 21 — Protection of Life',
      subtitle: 'Constitution of India',
      snippet: 'No person shall be deprived of his life...',
      badge: 'Article',
    },
    {
      id: 'case-1',
      kind: 'case_law',
      title: 'Maneka Gandhi v. Union of India',
      subtitle: 'Supreme Court 1978',
      snippet: 'Due process expansion',
      badge: 'Case Law',
    },
  ]);

  assert.equal(followUps.length, 3);
  assert.ok(followUps[0].includes('Article 21'));
  assert.ok(followUps[1].includes('Maneka Gandhi'));
});
