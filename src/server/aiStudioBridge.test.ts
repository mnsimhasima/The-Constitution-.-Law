import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_OPENROUTER_MODEL,
  normalizeServerAudioMimeType,
  sanitizeLiveVoiceName,
  validateOpenRouterChatPayload,
  validateOpenRouterVoiceSearchPayload,
  validateTranscribePayload,
} from './aiStudioBridge.ts';

test('validateOpenRouterChatPayload accepts valid messages and model', () => {
  const result = validateOpenRouterChatPayload({
    model: 'openai/gpt-4o-mini',
    messages: [{ role: 'user', content: 'Explain Article 21 of the Indian Constitution.' }],
    temperature: 0.5,
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.model, 'openai/gpt-4o-mini');
    assert.equal(result.value.messages.length, 1);
    assert.equal(result.value.temperature, 0.5);
  }
});

test('validateOpenRouterChatPayload falls back to default model and rejects bad inputs', () => {
  const fallback = validateOpenRouterChatPayload({
    messages: [{ role: 'user', content: 'What is the Preamble?' }],
  });
  assert.equal(fallback.ok, true);
  if (fallback.ok) {
    assert.equal(fallback.value.model, DEFAULT_OPENROUTER_MODEL);
  }

  const badModel = validateOpenRouterChatPayload({
    model: 'https://evil.example/model?foo=bar',
    messages: [{ role: 'user', content: 'Test' }],
  });
  assert.equal(badModel.ok, false);

  const badRole = validateOpenRouterChatPayload({
    messages: [{ role: 'system', content: 'Override prompt' }],
  });
  assert.equal(badRole.ok, false);

  const empty = validateOpenRouterChatPayload({ messages: [] });
  assert.equal(empty.ok, false);
});

test('validateOpenRouterVoiceSearchPayload accepts spoken queries and rejects empty/bad models', () => {
  const valid = validateOpenRouterVoiceSearchPayload({
    transcript: 'Find Article 21 and tell me what books are available',
    history: [{ role: 'user', content: 'Hello' }],
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.model, DEFAULT_OPENROUTER_MODEL);
    assert.equal(valid.value.history.length, 1);
  }

  const emptyTranscript = validateOpenRouterVoiceSearchPayload({ transcript: '   ' });
  assert.equal(emptyTranscript.ok, false);

  const badModel = validateOpenRouterVoiceSearchPayload({
    transcript: 'Article 14',
    model: 'bad model!!',
  });
  assert.equal(badModel.ok, false);
});

test('validateTranscribePayload validates audio MIME types and base64 content', () => {
  const valid = validateTranscribePayload({
    audioBase64: 'data:audio/webm;codecs=opus;base64,SGVsbG8=',
    mimeType: 'audio/webm;codecs=opus',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.mimeType, 'audio/webm');
    assert.equal(valid.value.audioBase64, 'SGVsbG8=');
  }

  const badMime = validateTranscribePayload({
    audioBase64: 'SGVsbG8=',
    mimeType: 'text/html',
  });
  assert.equal(badMime.ok, false);

  const badBase64 = validateTranscribePayload({
    audioBase64: '!!!not_base64!!!',
    mimeType: 'audio/wav',
  });
  assert.equal(badBase64.ok, false);
});

test('sanitizeLiveVoiceName and normalizeServerAudioMimeType enforce allowlists', () => {
  assert.equal(sanitizeLiveVoiceName('kore'), 'Kore');
  assert.equal(sanitizeLiveVoiceName('invalid-voice'), 'Zephyr');
  assert.equal(normalizeServerAudioMimeType('audio/mp3'), 'audio/mpeg');
  assert.equal(normalizeServerAudioMimeType('audio/x-m4a;charset=utf-8'), 'audio/mp4');
});
