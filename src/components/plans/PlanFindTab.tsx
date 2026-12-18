import { useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Gavel,
  Headphones,
  Landmark,
  Play,
  Scale,
  Video,
} from 'lucide-react';
import type { PlanCategoryRecord, StudyPlanRecord } from '../../types/backend';
import {
  formatCompletionCount,
  getCategoryTheme,
  getPlanCategoryNames,
} from './planUiUtils';

export type FindFilterKey =
  | 'all'
  | 'new'
  | '365_day'
  | 'video'
  | 'case_laws'
  | 'ambedkar_books';

const FIND_FILTERS: Array<{ id: FindFilterKey; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'new', label: 'New' },
  { id: '365_day', label: '365-Day Plans' },
  { id: 'video', label: 'Video Explanations' },
  { id: 'case_laws', label: 'Case Laws' },
  { id: 'ambedkar_books', label: 'Ambedkar Books' },
];

interface PlanFindTabProps {
  categories: PlanCategoryRecord[];
  plans: StudyPlanRecord[];
  searchQuery: string;
  onSelectPlan: (plan: StudyPlanRecord) => void;
}

function renderCategoryIcon(iconName: string) {
  switch (iconName) {
    case 'gavel':
      return <Gavel className="h-5 w-5" />;
    case 'scale':
      return <Scale className="h-5 w-5" />;
    case 'book-open':
      return <BookOpen className="h-5 w-5" />;
    case 'landmark':
    default:
      return <Landmark className="h-5 w-5" />;
  }
}

export function PlanFindTab({
  categories,
  plans,
  searchQuery,
  onSelectPlan,
}: PlanFindTabProps) {
  const [selectedParentCatId, setSelectedParentCatId] = useState<string | null>(null);
  const [selectedSubCatId, setSelectedSubCatId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<FindFilterKey>('all');
  const [seeAllCategoryId, setSeeAllCategoryId] = useState<string | null>(null);

  const parentCategories = useMemo(
    () =>
      categories
        .filter((c) => !c.isDeleted && c.isActive && !c.parentId)
        .sort((a, b) => a.displayOrder - b.displayOrder),
    [categories]
  );

  const subCategoriesForSelected = useMemo(() => {
    if (!selectedParentCatId) return [];
    return categories
      .filter((c) => !c.isDeleted && c.isActive && c.parentId === selectedParentCatId)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }, [categories, selectedParentCatId]);

  const filteredPlans = useMemo(() => {
    return plans.filter((plan) => {
      if (selectedParentCatId && !plan.categoryIds.includes(selectedParentCatId)) {
        // Also check if any sub-category belongs to that parent
        const matchingSub = categories.some(
          (c) => c.parentId === selectedParentCatId && plan.subCategoryIds.includes(c.id)
        );
        if (!matchingSub) return false;
      }
      if (selectedSubCatId && !plan.subCategoryIds.includes(selectedSubCatId)) {
        return false;
      }
      if (activeFilter === '365_day' && plan.durationDays < 300) return false;
      if (activeFilter === 'video' && !plan.hasVideo) return false;
      if (
        activeFilter === 'case_laws' &&
        !plan.categoryIds.includes('cat-case-laws') &&
        !plan.days.some((d) => d.items.some((it) => it.itemType === 'case_law'))
      ) {
        return false;
      }
      if (
        activeFilter === 'ambedkar_books' &&
        !plan.categoryIds.includes('cat-ambedkar-books') &&
        !plan.days.some((d) => d.items.some((it) => it.itemType === 'ambedkar_book'))
      ) {
        return false;
      }
      if (activeFilter === 'new' && plan.featuredRank > 5) return false;
      return true;
    });
  }, [plans, categories, selectedParentCatId, selectedSubCatId, activeFilter]);

  const featuredHeroPlans = useMemo(
    () => [...plans].sort((a, b) => a.featuredRank - b.featuredRank).slice(0, 5),
    [plans]
  );

  // "See all >" drilldown view
  if (seeAllCategoryId) {
    const isVideoRow = seeAllCategoryId === '__video_explanations__';
    const targetCategory = categories.find((c) => c.id === seeAllCategoryId);
    const list = isVideoRow
      ? filteredPlans.filter((p) => p.hasVideo)
      : filteredPlans.filter(
          (p) => p.categoryIds.includes(seeAllCategoryId) || p.subCategoryIds.includes(seeAllCategoryId)
        );

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSeeAllCategoryId(null)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-800 transition hover:border-blue-400 dark:border-slate-700 dark:bg-[#121620] dark:text-slate-100 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
            All Plans
          </button>
          <h2 className="truncate font-display text-lg font-bold text-slate-950 dark:text-white">
            {isVideoRow ? 'Watch & Learn Video Plans' : targetCategory?.name ?? 'Category Plans'}
          </h2>
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-500">
            {list.length}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              categories={categories}
              onClick={() => onSelectPlan(plan)}
            />
          ))}
        </div>
      </div>
    );
  }

  const showCategoryRows =
    !searchQuery.trim() && !selectedParentCatId && !selectedSubCatId && activeFilter === 'all';

  return (
    <div className="min-w-0 space-y-6">
      {/* 1. Featured Hero Carousel (Horizontal Smooth Snap Scrolling) */}
      {!searchQuery.trim() && !selectedParentCatId && activeFilter === 'all' && featuredHeroPlans.length > 0 && (
        <section aria-label="Featured study plans">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-950 dark:text-white sm:text-lg">
              Featured Study Tracks
            </h2>
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
              Swipe
            </span>
          </div>

          <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {featuredHeroPlans.map((plan) => {
              const { parents } = getPlanCategoryNames(plan, categories);
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => onSelectPlan(plan)}
                  className="group relative flex w-[84vw] max-w-[360px] shrink-0 snap-start flex-col overflow-hidden rounded-[22px] border border-slate-200/90 bg-white text-left shadow-sm transition hover:border-blue-500 hover:shadow-md dark:border-slate-800 dark:bg-[#121620] sm:w-[330px] cursor-pointer"
                >
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-900">
                    {plan.coverImageUrl ? (
                      <img
                        src={plan.coverImageUrl}
                        alt={plan.title}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-[#0F1E4A] to-[#2563EB]" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
                    <div className="absolute right-3 bottom-3 left-3 flex items-end justify-between gap-2 text-white">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] tabular-nums text-blue-200">
                        {plan.durationDays} {plan.durationDays === 1 ? 'Day' : 'Days'}
                        {parents[0] ? ` · ${parents[0].name}` : ''}
                      </span>
                      {plan.hasVideo && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-950/80 px-2 py-0.5 font-mono text-[10px] font-bold text-white backdrop-blur-sm">
                          <Play className="h-2.5 w-2.5 fill-current" />
                          Video
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <h3 className="line-clamp-2 font-display text-base font-bold leading-snug text-slate-950 dark:text-white">
                        {plan.title}
                      </h3>
                      <p className="mt-1 line-clamp-1 text-xs text-slate-500 dark:text-slate-400">
                        {plan.authorName} · {formatCompletionCount(plan.completionCount)}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 2. Dynamic Color-Coded Category Tiles (CMS-Driven) */}
      <section aria-label="Study plan categories">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-slate-950 dark:text-white sm:text-lg">
            Browse Categories
          </h2>
          {selectedParentCatId && (
            <button
              type="button"
              onClick={() => {
                setSelectedParentCatId(null);
                setSelectedSubCatId(null);
              }}
              className="text-xs font-bold text-[#2563EB] hover:underline dark:text-blue-400 cursor-pointer"
            >
              Reset Category
            </button>
          )}
        </div>

        <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {parentCategories.map((cat) => {
            const theme = getCategoryTheme(cat.colorToken);
            const isSelected = selectedParentCatId === cat.id;
            const subCount = categories.filter(
              (sub) => sub.parentId === cat.id && !sub.isDeleted && sub.isActive
            ).length;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  if (isSelected) {
                    setSelectedParentCatId(null);
                    setSelectedSubCatId(null);
                  } else {
                    setSelectedParentCatId(cat.id);
                    setSelectedSubCatId(null);
                  }
                }}
                className={`flex min-h-[84px] min-w-[152px] shrink-0 snap-start flex-col justify-between rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  isSelected
                    ? 'border-[#2563EB] bg-[#2563EB] text-white shadow-md shadow-blue-600/20'
                    : `${theme.cardBg} ${theme.cardBorder} text-slate-950 hover:border-blue-400 dark:text-white`
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={isSelected ? 'text-white' : theme.accentText}>
                    {renderCategoryIcon(cat.iconName)}
                  </span>
                  <span
                    className={`font-mono text-[10px] font-bold tabular-nums ${
                      isSelected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {subCount} topics
                  </span>
                </div>
                <p className="mt-2 font-display text-sm font-bold leading-tight">{cat.name}</p>
              </button>
            );
          })}
        </div>

        {/* Sub-Category Horizontal Selector when a Parent Category is selected */}
        {selectedParentCatId && subCategoriesForSelected.length > 0 && (
          <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              type="button"
              onClick={() => setSelectedSubCatId(null)}
              className={`min-h-[44px] shrink-0 rounded-xl px-3.5 text-xs font-bold transition cursor-pointer ${
                !selectedSubCatId
                  ? 'bg-slate-950 text-white dark:bg-white dark:text-slate-950'
                  : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-[#121620] dark:text-slate-200'
              }`}
            >
              All Sub-Categories
            </button>
            {subCategoriesForSelected.map((sub) => {
              const active = selectedSubCatId === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSelectedSubCatId(active ? null : sub.id)}
                  className={`min-h-[44px] shrink-0 rounded-xl px-3.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-[#121620] dark:text-slate-200'
                  }`}
                >
                  {sub.name}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Interactive Filter Controls */}
      <div
        role="tablist"
        aria-label="Filter study plans"
        className="flex items-center gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {FIND_FILTERS.map((filter) => {
          const active = activeFilter === filter.id;
          return (
            <button
              key={filter.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveFilter(filter.id)}
              className={`min-h-[44px] shrink-0 rounded-xl px-3.5 text-xs font-bold transition cursor-pointer ${
                active
                  ? 'bg-[#2563EB] text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-400 dark:border-slate-800 dark:bg-[#121620] dark:text-slate-200'
              }`}
            >
              {filter.label}
            </button>
          );
        })}
      </div>

      {/* 4. Categorized Horizontal Rows OR Filtered Results Grid */}
      {showCategoryRows ? (
        <div className="space-y-7">
          {parentCategories.map((cat) => {
            const catPlans = plans.filter((p) => p.categoryIds.includes(cat.id));
            if (catPlans.length === 0) return null;
            return (
              <section key={cat.id} aria-label={cat.name}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-base font-bold text-slate-950 dark:text-white sm:text-lg">
                      {cat.name}
                    </h2>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {cat.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSeeAllCategoryId(cat.id)}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-0.5 text-xs font-bold text-[#2563EB] hover:underline dark:text-blue-400 cursor-pointer"
                  >
                    <span>See all</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {catPlans.map((plan) => (
                    <div key={plan.id} className="w-[76vw] max-w-[300px] shrink-0 snap-start sm:w-[290px]">
                      <PlanCard
                        plan={plan}
                        categories={categories}
                        onClick={() => onSelectPlan(plan)}
                      />
                    </div>
                  ))}
                </div>
              </section>
            );
          })}

          {/* Watch & Learn Video Plans Horizontal Row */}
          {plans.some((p) => p.hasVideo) && (
            <section aria-label="Watch and learn video plans">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate font-display text-base font-bold text-slate-950 dark:text-white sm:text-lg">
                    Watch &amp; Learn Video Plans
                  </h2>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    Guided legal video briefings paired with primary articles and case judgments
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSeeAllCategoryId('__video_explanations__')}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-0.5 text-xs font-bold text-[#2563EB] hover:underline dark:text-blue-400 cursor-pointer"
                >
                  <span>See all</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {plans
                  .filter((p) => p.hasVideo)
                  .map((plan) => (
                    <div key={plan.id} className="w-[76vw] max-w-[300px] shrink-0 snap-start sm:w-[290px]">
                      <PlanCard
                        plan={plan}
                        categories={categories}
                        onClick={() => onSelectPlan(plan)}
                      />
                    </div>
                  ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <section aria-label="Filtered plans">
          {filteredPlans.length === 0 ? (
            <div className="rounded-[22px] border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-[#121620]">
              <p className="font-display text-base font-bold text-slate-900 dark:text-white">
                No plans match this filter
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try clearing your category filter or search phrase.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPlans.map((plan) => (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  categories={categories}
                  onClick={() => onSelectPlan(plan)}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function PlanCard({
  plan,
  categories,
  onClick,
}: {
  plan: StudyPlanRecord;
  categories: PlanCategoryRecord[];
  onClick: () => void;
}) {
  const { parents, subs } = getPlanCategoryNames(plan, categories);
  const categoryLine = [parents[0]?.name, subs[0]?.name].filter(Boolean).join(' · ');

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full w-full flex-col overflow-hidden rounded-[20px] border border-slate-200/90 bg-white text-left transition hover:border-blue-500 hover:shadow-md dark:border-slate-800 dark:bg-[#121620] cursor-pointer"
    >
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-900">
        {plan.coverImageUrl ? (
          <img
            src={plan.coverImageUrl}
            alt={plan.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-[#0F1E4A] to-[#2563EB]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-transparent" />
        <div className="absolute right-2.5 bottom-2.5 left-2.5 flex items-center justify-between gap-2 text-white">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-[0.1em] tabular-nums">
            <Calendar className="h-3 w-3" />
            {plan.durationDays}d
          </span>
          <div className="flex items-center gap-1.5">
            {plan.hasVideo && (
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-950/75 px-1.5 py-0.5 font-mono text-[10px] font-bold">
                <Video className="h-3 w-3" />
                Video
              </span>
            )}
            {plan.hasAudio && (
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-950/75 px-1.5 py-0.5 font-mono text-[10px] font-bold">
                <Headphones className="h-3 w-3" />
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-3.5">
        <div>
          {categoryLine && (
            <p className="truncate font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-blue-600 dark:text-blue-400">
              {categoryLine}
            </p>
          )}
          <h3 className="mt-1 line-clamp-2 font-display text-sm font-bold leading-snug text-slate-950 dark:text-white sm:text-base">
            {plan.title}
          </h3>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {plan.subtitle || plan.description}
          </p>
        </div>

        <p className="mt-3 truncate font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
          {plan.authorName} · {formatCompletionCount(plan.completionCount)}
        </p>
      </div>
    </button>
  );
}
