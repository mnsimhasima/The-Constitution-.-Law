import assert from 'node:assert/strict';
import test from 'node:test';
import {
  base64ToInt16Pcm,
  computeNextPlaybackStartTime,
  computeRmsLevel,
  downsampleFloat32To16k,
  float32ToInt16Pcm,
  int16PcmToBase64,
  int16PcmToFloat32,
  normalizeAudioMimeType,
} from './liveAudioPcm.ts';

test('float32ToInt16Pcm -> base64 -> int16 -> float32 round-trip preserves waveform', () => {
  const input = new Float32Array([-1, -0.5, 0, 0.25, 0.75, 1]);
  const pcm = float32ToInt16Pcm(input);
  assert.equal(pcm[0], -32768);
  assert.equal(pcm[2], 0);
  assert.equal(pcm[5], 32767);

  const b64 = int16PcmToBase64(pcm);
  const decodedPcm = base64ToInt16Pcm(b64);
  assert.deepEqual(Array.from(decodedPcm), Array.from(pcm));

  const restored = int16PcmToFloat32(decodedPcm);
  for (let i = 0; i < input.length; i += 1) {
    assert.ok(
      Math.abs(restored[i] - input[i]) < 0.001,
      `Sample ${i} drifted: ${restored[i]} vs ${input[i]}`
    );
  }
});

test('downsampleFloat32To16k accurately downsamples 48kHz to 16kHz (3:1 ratio)', () => {
  const input = new Float32Array([0.3, 0.3, 0.3, -0.6, -0.6, -0.6, 0.9, 0.9, 0.9]);
  const out = downsampleFloat32To16k(input, 48_000);
  assert.equal(out.length, 3);
  assert.ok(Math.abs(out[0] - 0.3) < 0.0001);
  assert.ok(Math.abs(out[1] - -0.6) < 0.0001);
  assert.ok(Math.abs(out[2] - 0.9) < 0.0001);
});

test('downsampleFloat32To16k returns identical samples when already at 16kHz', () => {
  const input = new Float32Array([0.1, -0.2, 0.4]);
  const out = downsampleFloat32To16k(input, 16_000);
  assert.equal(out, input);
});

test('computeNextPlaybackStartTime schedules gapless playback without overlap or drift', () => {
  const first = computeNextPlaybackStartTime(1.0, 0, 0.25);
  assert.equal(first.startAt, 1.0);
  assert.equal(first.nextStartTime, 1.25);

  // Second chunk arrives before first finishes -> starts exactly at 1.25
  const second = computeNextPlaybackStartTime(1.08, first.nextStartTime, 0.25);
  assert.equal(second.startAt, 1.25);
  assert.equal(second.nextStartTime, 1.5);

  // Third chunk arrives after a pause -> snaps forward to currentTime
  const third = computeNextPlaybackStartTime(3.2, second.nextStartTime, 0.5);
  assert.equal(third.startAt, 3.2);
  assert.equal(third.nextStartTime, 3.7);
});

test('normalizeAudioMimeType strips codec parameters and maps aliases', () => {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/x-wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType('audio/mp3'), 'audio/mpeg');
  assert.equal(normalizeAudioMimeType('audio/x-m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType(''), 'audio/webm');
});

test('computeRmsLevel returns bounded 0..1 amplitude level', () => {
  assert.equal(computeRmsLevel(new Float32Array([])), 0);
  assert.equal(computeRmsLevel(new Float32Array([0, 0, 0])), 0);
  assert.equal(computeRmsLevel(new Float32Array([1, -1, 1, -1])), 1);
  const quiet = computeRmsLevel(new Float32Array([0.1, -0.1, 0.1, -0.1]));
  assert.ok(quiet > 0.3 && quiet < 0.4);
});
