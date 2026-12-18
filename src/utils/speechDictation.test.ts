import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatDictationError,
  getSpeechRecognitionConstructor,
  mapLanguageToSpeechLocale,
  mergeDictatedTranscript,
} from './speechDictation';

test('mapLanguageToSpeechLocale maps app languages to BCP-47 speech recognition locales', () => {
  assert.equal(mapLanguageToSpeechLocale('en'), 'en-US');
  assert.equal(mapLanguageToSpeechLocale('te'), 'te-IN');
  assert.equal(mapLanguageToSpeechLocale('hi'), 'hi-IN');
  assert.equal(mapLanguageToSpeechLocale('fr'), 'fr-FR');
});

test('mergeDictatedTranscript appends spoken text cleanly with single spacing', () => {
  assert.equal(mergeDictatedTranscript('', 'Article 21 protects life and liberty'), 'Article 21 protects life and liberty');
  assert.equal(
    mergeDictatedTranscript('Key takeaway:', '  equality before the   law  '),
    'Key takeaway: equality before the law'
  );
  assert.equal(mergeDictatedTranscript('Existing note', '   '), 'Existing note');
});

test('getSpeechRecognitionConstructor detects standard and webkit constructors safely', () => {
  class MockStandard {}
  class MockWebkit {}

  assert.equal(getSpeechRecognitionConstructor(null), null);
  assert.equal(getSpeechRecognitionConstructor({}), null);
  assert.equal(
    getSpeechRecognitionConstructor({ SpeechRecognition: MockStandard, webkitSpeechRecognition: MockWebkit }),
    MockStandard
  );
  assert.equal(
    getSpeechRecognitionConstructor({ webkitSpeechRecognition: MockWebkit }),
    MockWebkit
  );
});

test('formatDictationError returns human-readable guidance for permission and hardware errors', () => {
  assert.match(formatDictationError('not-allowed'), /permission/i);
  assert.match(formatDictationError('audio-capture'), /microphone/i);
  assert.equal(formatDictationError('aborted'), '');
});
