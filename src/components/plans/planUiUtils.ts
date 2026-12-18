import type {
  PlanCategoryColorToken,
  PlanCategoryRecord,
  PlanDayItemType,
  PlanDayRecord,
  StudyPlanRecord,
  UserPlanProgressRecord,
} from '../../types/backend';

export interface CategoryThemeClasses {
  cardBg: string;
  cardBorder: string;
  accentText: string;
  badgeBg: string;
  barBg: string;
}

const COLOR_MAP: Record<PlanCategoryColorToken, CategoryThemeClasses> = {
  cobalt: {
    cardBg: 'bg-blue-50/90 dark:bg-blue-950/35',
    cardBorder: 'border-blue-200 dark:border-blue-800/70',
    accentText: 'text-blue-700 dark:text-blue-300',
    badgeBg: 'bg-blue-600 text-white',
    barBg: 'bg-[#2563EB]',
  },
  emerald: {
    cardBg: 'bg-emerald-50/90 dark:bg-emerald-950/35',
    cardBorder: 'border-emerald-200 dark:border-emerald-800/70',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    badgeBg: 'bg-emerald-600 text-white',
    barBg: 'bg-emerald-600',
  },
  amber: {
    cardBg: 'bg-amber-50/90 dark:bg-amber-950/35',
    cardBorder: 'border-amber-200 dark:border-amber-800/70',
    accentText: 'text-amber-800 dark:text-amber-300',
    badgeBg: 'bg-amber-600 text-white',
    barBg: 'bg-amber-600',
  },
  sapphire: {
    cardBg: 'bg-indigo-50/90 dark:bg-indigo-950/35',
    cardBorder: 'border-indigo-200 dark:border-indigo-800/70',
    accentText: 'text-indigo-700 dark:text-indigo-300',
    badgeBg: 'bg-indigo-600 text-white',
    barBg: 'bg-indigo-600',
  },
  rose: {
    cardBg: 'bg-rose-50/90 dark:bg-rose-950/35',
    cardBorder: 'border-rose-200 dark:border-rose-800/70',
    accentText: 'text-rose-700 dark:text-rose-300',
    badgeBg: 'bg-rose-600 text-white',
    barBg: 'bg-rose-600',
  },
  slate: {
    cardBg: 'bg-slate-100/90 dark:bg-slate-800/50',
    cardBorder: 'border-slate-300 dark:border-slate-700',
    accentText: 'text-slate-700 dark:text-slate-300',
    badgeBg: 'bg-slate-700 text-white',
    barBg: 'bg-slate-700',
  },
};

export function getCategoryTheme(token: PlanCategoryColorToken): CategoryThemeClasses {
  return COLOR_MAP[token] ?? COLOR_MAP.cobalt;
}

export function formatPlanItemTypeLabel(itemType: PlanDayItemType): string {
  switch (itemType) {
    case 'video_commentary':
      return 'Explanation & Video';
    case 'case_law':
      return 'Case Law Breakdown';
    case 'law_section':
      return 'Statutory Law Section';
    case 'ambedkar_book':
      return 'Dr. Ambedkar Book';
    case 'constitution_article':
    default:
      return 'Constitution Article';
  }
}

export function formatCompletionCount(count: number): string {
  if (count >= 1000) {
    return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}K completed`;
  }
  if (count > 0) {
    return `${count} completed`;
  }
  return 'New track';
}

export function isPlanDayCompleted(
  day: PlanDayRecord,
  progressList: UserPlanProgressRecord[]
): boolean {
  const activeItems = day.items.filter((it) => !it.isDeleted);
  if (activeItems.length === 0) return false;
  return activeItems.every((it) =>
    progressList.some(
      (p) => p.planDayId === day.id && p.planDayItemId === it.id && p.isCompleted
    )
  );
}

export function getPlanProgressSummary(
  plan: StudyPlanRecord,
  progressList: UserPlanProgressRecord[]
): {
  completedDays: number;
  authoredDays: number;
  totalPlanDays: number;
  completedItems: number;
  totalItems: number;
  percentage: number;
} {
  const activeDays = plan.days.filter((d) => !d.isDeleted);
  const completedDays = activeDays.filter((d) => isPlanDayCompleted(d, progressList)).length;
  const allItems = activeDays.flatMap((d) => d.items.filter((it) => !it.isDeleted));
  const completedItems = allItems.filter((it) =>
    progressList.some((p) => p.planDayItemId === it.id && p.isCompleted)
  ).length;
  const totalDenominator = Math.max(1, plan.durationDays);
  const percentage =
    completedDays > 0
      ? Math.min(100, Math.round((completedDays / totalDenominator) * 100))
      : allItems.length > 0
        ? Math.min(100, Math.round((completedItems / allItems.length) * 100))
        : 0;
  return {
    completedDays,
    authoredDays: activeDays.length,
    totalPlanDays: plan.durationDays,
    completedItems,
    totalItems: allItems.length,
    percentage,
  };
}

export function getPlanCategoryNames(
  plan: StudyPlanRecord,
  categories: PlanCategoryRecord[]
): { parents: PlanCategoryRecord[]; subs: PlanCategoryRecord[] } {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const parents = plan.categoryIds
    .map((id) => catMap.get(id))
    .filter((c): c is PlanCategoryRecord => Boolean(c && !c.isDeleted));
  const subs = plan.subCategoryIds
    .map((id) => catMap.get(id))
    .filter((c): c is PlanCategoryRecord => Boolean(c && !c.isDeleted));
  return { parents, subs };
}

export function buildPlanSearchHaystack(
  plan: StudyPlanRecord,
  categories: PlanCategoryRecord[]
): string {
  const { parents, subs } = getPlanCategoryNames(plan, categories);
  return [
    plan.title,
    plan.subtitle,
    plan.description,
    plan.authorName,
    ...parents.map((c) => c.name),
    ...subs.map((c) => c.name),
    ...plan.days.flatMap((d) => [
      d.title,
      d.subtitle,
      d.commentaryText,
      ...d.items.flatMap((it) => [
        it.title,
        it.subtitle,
        it.articleRef,
        it.caseName,
        it.legalSections,
      ]),
    ]),
  ]
    .join(' ')
    .toLowerCase();
}
