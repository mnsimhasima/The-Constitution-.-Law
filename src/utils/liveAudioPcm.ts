/**
 * Pure PCM audio utilities for Gemini Live API (16kHz input / 24kHz gapless scheduled output)
 * and audio transcription MIME normalization.
 */

export const LIVE_INPUT_SAMPLE_RATE = 16_000;
export const LIVE_OUTPUT_SAMPLE_RATE = 24_000;

export function float32ToInt16Pcm(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, input[i]));
    output[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
  }
  return output;
}

export function int16PcmToFloat32(pcm: Int16Array): Float32Array<ArrayBuffer> {
  const output = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) {
    output[i] = pcm[i] / 32768;
  }
  return output;
}

export function int16PcmToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToInt16Pcm(base64: string): Int16Array {
  let bytes: Uint8Array;
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } else {
    const binary = atob(base64);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
  }

  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const pcm = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    pcm[i] = view.getInt16(i * 2, true);
  }
  return pcm;
}

/**
 * Downsamples Float32 PCM audio from arbitrary browser capture rates (e.g. 48kHz / 44.1kHz)
 * down to 16kHz mono for Gemini Live realtime input.
 */
export function downsampleFloat32To16k(
  input: Float32Array,
  inputSampleRate: number
): Float32Array {
  if (
    !Number.isFinite(inputSampleRate) ||
    inputSampleRate <= 0 ||
    Math.abs(inputSampleRate - LIVE_INPUT_SAMPLE_RATE) < 1
  ) {
    return input;
  }

  const ratio = inputSampleRate / LIVE_INPUT_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);

  if (ratio > 1) {
    for (let i = 0; i < outputLength; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j += 1) {
        sum += input[j];
        count += 1;
      }
      output[i] = count > 0 ? sum / count : input[Math.min(start, input.length - 1)] ?? 0;
    }
    return output;
  }

  // Upsample via linear interpolation if input rate is lower than 16kHz
  for (let i = 0; i < outputLength; i += 1) {
    const srcPos = i * ratio;
    const low = Math.floor(srcPos);
    const high = Math.min(input.length - 1, low + 1);
    const frac = srcPos - low;
    output[i] = input[low] * (1 - frac) + input[high] * frac;
  }
  return output;
}

/**
 * Computes gapless scheduled start timestamp for Web Audio API playback chunks.
 */
export function computeNextPlaybackStartTime(
  currentTime: number,
  nextStartTime: number,
  bufferDuration: number
): { startAt: number; nextStartTime: number } {
  const safeCurrent = Math.max(0, currentTime);
  const safeDuration = Math.max(0, bufferDuration);
  const startAt = Math.max(safeCurrent, nextStartTime);
  return {
    startAt,
    nextStartTime: startAt + safeDuration,
  };
}

export function normalizeAudioMimeType(rawMimeType: string): string {
  const base = rawMimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!base) return 'audio/webm';
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  return base;
}

export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return Math.min(1, rms * 3.5);
}

export function buildGeminiLiveWebSocketUrl(
  voiceName: string,
  topic?: string,
  overrideBaseUrl?: string
): string {
  const params = new URLSearchParams({ voice: voiceName });
  if (topic && topic.trim().length > 0) {
    params.set('topic', topic.trim().slice(0, 120));
  }

  const normalizedOverride = (overrideBaseUrl ?? '').trim().replace(/\/+$/, '');
  if (normalizedOverride) {
    try {
      const parsed = new URL(normalizedOverride);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/api/gemini/live?${params.toString()}`;
    } catch {
      // Fall through to window.location
    }
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/gemini/live?${params.toString()}`;
}
