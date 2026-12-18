import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AMBEDKAR_AUDIO_COVER,
  AMBEDKAR_HISTORY_COVER,
  clampTourStepIndex,
  CONSTITUTION_ARCH_COVER,
  getNextTourStepIndex,
  getPrevTourStepIndex,
  hasCompletedWelcomeTour,
  markWelcomeTourCompleted,
  resetWelcomeTourCompletion,
  type TourStorageLike,
  WELCOME_TOUR_STEPS,
} from './welcomeTour.ts';

function createMemoryStorage(): TourStorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

test('WELCOME_TOUR_STEPS covers Ambedkar legacy, Books & Structures navigation, and manual audio playback', () => {
  assert.equal(WELCOME_TOUR_STEPS.length, 3);
  assert.equal(WELCOME_TOUR_STEPS[0].actionKind, 'open-ambedkar');
  assert.equal(WELCOME_TOUR_STEPS[1].actionKind, 'open-books-structures');
  assert.equal(WELCOME_TOUR_STEPS[2].actionKind, 'play-manual-audio');

  assert.equal(WELCOME_TOUR_STEPS[0].coverImage, AMBEDKAR_HISTORY_COVER);
  assert.equal(WELCOME_TOUR_STEPS[1].coverImage, CONSTITUTION_ARCH_COVER);
  assert.equal(WELCOME_TOUR_STEPS[2].coverImage, AMBEDKAR_AUDIO_COVER);

  for (const step of WELCOME_TOUR_STEPS) {
    assert.ok(step.title.length > 0);
    assert.ok(step.summary.length > 0);
    assert.equal(step.highlights.length, 3);
    assert.ok(step.coverImage.startsWith('/src/assets/images/'));
  }
});

test('Tour navigation helpers clamp step indexes safely', () => {
  assert.equal(clampTourStepIndex(-5), 0);
  assert.equal(clampTourStepIndex(99), 2);
  assert.equal(getNextTourStepIndex(0), 1);
  assert.equal(getNextTourStepIndex(2), 2);
  assert.equal(getPrevTourStepIndex(2), 1);
  assert.equal(getPrevTourStepIndex(0), 0);
});

test('Welcome tour persistence helpers track completion and reset cleanly', () => {
  const storage = createMemoryStorage();
  assert.equal(hasCompletedWelcomeTour(storage), false);

  markWelcomeTourCompleted(storage);
  assert.equal(hasCompletedWelcomeTour(storage), true);

  resetWelcomeTourCompletion(storage);
  assert.equal(hasCompletedWelcomeTour(storage), false);
});
