import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLANS_CATALOG_CACHE_KEY,
  SPOTLIGHTS_CACHE_KEY,
  filterActivePublishedPlans,
  loadInitialPlansCatalog,
  loadInitialSpotlights,
  mergeLivePlansCatalog,
  mergeLiveSpotlights,
  savePlansCatalogToStorage,
  saveSpotlightsToStorage,
  type StorageLike,
} from './offlineCatalogFallback';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test('loadInitialPlansCatalog provides complete bundled categories and published plans offline', () => {
  const storage = createMemoryStorage();
  const initial = loadInitialPlansCatalog(storage);

  assert.ok(initial.categories.length >= 10, 'Expected parent + sub-categories in bundled seed');
  const parentNames = initial.categories
    .filter((c) => c.parentId === null)
    .map((c) => c.name);
  assert.ok(parentNames.includes('Constitution'));
  assert.ok(parentNames.includes('Law'));
  assert.ok(parentNames.includes('Ambedkar Books'));
  assert.ok(parentNames.includes('Case Laws'));

  const published = filterActivePublishedPlans(initial.plans);
  assert.ok(published.length >= 4, 'Expected at least 4 published study plans in bundled seed');
  assert.ok(published.every((p) => p.days.length > 0), 'Every seeded plan should include authored days');
});

test('mergeLivePlansCatalog never wipes out bundled plans when offline or remote returns empty', () => {
  const initial = loadInitialPlansCatalog(null);
  const afterNull = mergeLivePlansCatalog(initial, null);
  assert.equal(afterNull.plans.length, initial.plans.length);
  assert.equal(afterNull.categories.length, initial.categories.length);

  const afterEmpty = mergeLivePlansCatalog(initial, { categories: [], plans: [] });
  assert.equal(afterEmpty.plans.length, initial.plans.length);
  assert.equal(afterEmpty.categories.length, initial.categories.length);
});

test('loadInitialPlansCatalog restores cached CMS updates from storage', () => {
  const storage = createMemoryStorage();
  const initial = loadInitialPlansCatalog(storage);
  const customPlan = { ...initial.plans[0], id: 'cms-custom-plan', title: 'Live CMS Updated Plan' };
  savePlansCatalogToStorage({ categories: initial.categories, plans: [customPlan] }, storage);

  assert.ok(storage.getItem(PLANS_CATALOG_CACHE_KEY));
  const restored = loadInitialPlansCatalog(storage);
  assert.equal(restored.plans[0].id, 'cms-custom-plan');
  assert.equal(restored.plans[0].title, 'Live CMS Updated Plan');
});

test('loadInitialSpotlights provides 6-frame bundled Spotlight so modal always opens offline', () => {
  const storage = createMemoryStorage();
  const initial = loadInitialSpotlights(storage);

  assert.ok(initial.todaySpotlight, 'Expected bundled todaySpotlight');
  assert.equal(initial.todaySpotlight.frames.length, 6);
  assert.equal(initial.todaySpotlight.frames[0].frameType, 'overview');
  assert.equal(initial.todaySpotlight.frames[1].frameType, 'video');
  assert.equal(initial.todaySpotlight.frames[2].frameType, 'long_definition');
  assert.equal(initial.todaySpotlight.frames[3].frameType, 'actual_article');
  assert.equal(initial.todaySpotlight.frames[4].frameType, 'current_situation');
  assert.equal(initial.todaySpotlight.frames[5].frameType, 'video');
});

test('mergeLiveSpotlights preserves bundled spotlight on network failure and promotes valid CMS updates', () => {
  const storage = createMemoryStorage();
  const initial = loadInitialSpotlights(storage);

  const afterFailure = mergeLiveSpotlights(initial, null, []);
  assert.equal(afterFailure.todaySpotlight.id, initial.todaySpotlight.id);
  assert.equal(afterFailure.todaySpotlight.frames.length, 6);

  const liveSpotlight = {
    ...initial.todaySpotlight,
    id: 'spotlight-live-cms',
    title: 'Article 19: Freedom of Speech & Expression',
  };
  const afterLive = mergeLiveSpotlights(initial, liveSpotlight, [liveSpotlight]);
  assert.equal(afterLive.todaySpotlight.id, 'spotlight-live-cms');
  saveSpotlightsToStorage(afterLive, storage);
  assert.ok(storage.getItem(SPOTLIGHTS_CACHE_KEY));

  const restored = loadInitialSpotlights(storage);
  assert.equal(restored.todaySpotlight.id, 'spotlight-live-cms');
});
