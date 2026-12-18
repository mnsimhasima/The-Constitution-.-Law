import { createSeedPlanCategories, createSeedStudyPlans } from '../data/plansSeedData';
import { createSeededSampleSpotlight } from '../data/spotlightSeedData';
import type {
  DailySpotlightRecord,
  PlanCategoryRecord,
  PlansBootstrapPayload,
  StudyPlanRecord,
} from '../types/backend';

export const PLANS_CATALOG_CACHE_KEY = 'constitution_law_plans_catalog_v1';
export const SPOTLIGHTS_CACHE_KEY = 'constitution_law_spotlights_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SpotlightsCatalogState {
  spotlights: DailySpotlightRecord[];
  todaySpotlight: DailySpotlightRecord;
}

export function loadInitialPlansCatalog(
  storage?: StorageLike | null
): PlansBootstrapPayload {
  const fallback: PlansBootstrapPayload = {
    categories: createSeedPlanCategories(),
    plans: createSeedStudyPlans(),
  };

  if (!storage) return fallback;

  try {
    const raw = storage.getItem(PLANS_CATALOG_CACHE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PlansBootstrapPayload>;
    const categories =
      Array.isArray(parsed.categories) && parsed.categories.length > 0
        ? parsed.categories
        : fallback.categories;
    const plans =
      Array.isArray(parsed.plans) && parsed.plans.length > 0 ? parsed.plans : fallback.plans;
    return { categories, plans };
  } catch {
    return fallback;
  }
}

export function savePlansCatalogToStorage(
  catalog: PlansBootstrapPayload,
  storage?: StorageLike | null
): void {
  if (!storage) return;
  if (catalog.categories.length === 0 && catalog.plans.length === 0) return;
  try {
    storage.setItem(PLANS_CATALOG_CACHE_KEY, JSON.stringify(catalog));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeLivePlansCatalog(
  current: PlansBootstrapPayload,
  live: Partial<PlansBootstrapPayload> | null | undefined
): PlansBootstrapPayload {
  if (!live) return current;
  const nextCategories =
    Array.isArray(live.categories) && live.categories.length > 0
      ? live.categories
      : current.categories;
  const nextPlans =
    Array.isArray(live.plans) && live.plans.length > 0 ? live.plans : current.plans;
  return {
    categories: nextCategories,
    plans: nextPlans,
  };
}

export function loadInitialSpotlights(
  storage?: StorageLike | null
): SpotlightsCatalogState {
  const seed = createSeededSampleSpotlight();
  const fallback: SpotlightsCatalogState = {
    spotlights: [seed],
    todaySpotlight: seed,
  };

  if (!storage) return fallback;

  try {
    const raw = storage.getItem(SPOTLIGHTS_CACHE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SpotlightsCatalogState>;
    const cachedList =
      Array.isArray(parsed.spotlights) && parsed.spotlights.length > 0
        ? parsed.spotlights.filter((s) => s && Array.isArray(s.frames) && s.frames.length > 0)
        : [];
    const cachedToday =
      parsed.todaySpotlight &&
      Array.isArray(parsed.todaySpotlight.frames) &&
      parsed.todaySpotlight.frames.length > 0
        ? parsed.todaySpotlight
        : cachedList[0] ?? null;

    if (!cachedToday) return fallback;
    return {
      spotlights: cachedList.length > 0 ? cachedList : [cachedToday],
      todaySpotlight: cachedToday,
    };
  } catch {
    return fallback;
  }
}

export function saveSpotlightsToStorage(
  state: SpotlightsCatalogState,
  storage?: StorageLike | null
): void {
  if (!storage) return;
  try {
    storage.setItem(SPOTLIGHTS_CACHE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeLiveSpotlights(
  current: SpotlightsCatalogState,
  liveToday: DailySpotlightRecord | null | undefined,
  liveList: DailySpotlightRecord[] | null | undefined
): SpotlightsCatalogState {
  const validList = Array.isArray(liveList)
    ? liveList.filter((s) => s && Array.isArray(s.frames) && s.frames.length > 0)
    : [];
  const validToday =
    liveToday && Array.isArray(liveToday.frames) && liveToday.frames.length > 0
      ? liveToday
      : validList[0] ?? null;

  if (!validToday && validList.length === 0) {
    return current;
  }

  const nextToday = validToday ?? current.todaySpotlight;
  const nextList = validList.length > 0 ? validList : [nextToday];
  return {
    spotlights: nextList,
    todaySpotlight: nextToday,
  };
}

export function filterActivePublishedPlans(plans: StudyPlanRecord[]): StudyPlanRecord[] {
  return plans.filter((p) => !p.isDeleted && p.status === 'published');
}

export function filterActivePlanCategories(
  categories: PlanCategoryRecord[]
): PlanCategoryRecord[] {
  return categories.filter((c) => !c.isDeleted && c.isActive);
}
