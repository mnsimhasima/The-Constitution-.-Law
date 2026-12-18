import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FolderTree,
  Layers,
  Plus,
  Send,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import type { StaffActor } from '../../hooks/useBackendStore';
import type {
  CmsBook,
  PlanCategoryColorToken,
  PlanCategoryRecord,
  PlanDayItemRecord,
  PlanDayItemType,
  PlanDayRecord,
  PlanStatus,
  StaffRole,
  StudyPlanRecord,
} from '../../types/backend';
import {
  canDeletePlanCatalog,
  canManagePlanCatalog,
  canReviewAndPublishPlan,
} from '../../utils/rbacLogic';

interface AdminPlansPanelProps {
  activeRole: StaffRole;
  actor: StaffActor;
  cmsBooks: CmsBook[];
  categories: PlanCategoryRecord[];
  plans: StudyPlanRecord[];
  onSaveCategory: (
    category: Partial<PlanCategoryRecord> & { name: string },
    actor: StaffActor
  ) => Promise<PlanCategoryRecord>;
  onReorderCategories: (orderedIds: string[], actor: StaffActor) => Promise<void>;
  onDeleteCategory: (categoryId: string, actor: StaffActor) => Promise<void>;
  onSavePlan: (
    plan: Partial<StudyPlanRecord> & { title: string },
    actor: StaffActor
  ) => Promise<StudyPlanRecord>;
  onReviewPlan: (
    planId: string,
    status: PlanStatus,
    reviewNotes: string,
    actor: StaffActor
  ) => Promise<StudyPlanRecord>;
  onDeletePlan: (planId: string, actor: StaffActor) => Promise<void>;
  onUploadMedia: (
    file: File,
    planId?: string
  ) => Promise<{
    assetId: string;
    mediaUrl: string;
    publicUrl: string;
    mimeType: string;
    byteSize: number;
  }>;
}

type PlansCmsTab = 'plans' | 'categories' | 'review';

const COLOR_OPTIONS: PlanCategoryColorToken[] = [
  'cobalt',
  'emerald',
  'amber',
  'sapphire',
  'rose',
  'slate',
];

const STATUS_STYLE: Record<PlanStatus, string> = {
  published: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  in_review: 'bg-amber-50 text-amber-800 border-amber-200',
  draft: 'bg-slate-100 text-slate-700 border-slate-200',
  changes_requested: 'bg-rose-50 text-rose-700 border-rose-200',
};

function createEmptyPlan(actor: StaffActor): StudyPlanRecord {
  const nowIso = new Date().toISOString();
  const id = `plan-${Date.now().toString(36)}`;
  const dayId = `${id}-day-1`;
  return {
    id,
    slug: id,
    title: '',
    subtitle: '',
    description: '',
    categoryIds: ['cat-constitution'],
    subCategoryIds: [],
    durationDays: 1,
    coverImageUrl: '/media/plans/plan-constitution-365-cover.jpg',
    introVideoUrl: '',
    hasVideo: false,
    hasAudio: false,
    authorName: actor.email.split('@')[0] || 'Editorial Bench',
    authorRole: 'Constitutional Educator',
    authorBio: '',
    featuredRank: 5,
    completionCount: 0,
    status: 'draft',
    reviewNotes: '',
    reviewedByEmail: '',
    createdByUid: actor.uid,
    createdByEmail: actor.email,
    versionNumber: 1,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    days: [
      {
        id: dayId,
        planId: id,
        dayNumber: 1,
        title: 'Day 1 Orientation',
        subtitle: '',
        commentaryText: '',
        explanationVideoUrl: '',
        videoDurationSec: 0,
        authorNote: '',
        estimatedMinutes: 5,
        versionNumber: 1,
        isDeleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [],
      },
    ],
  };
}

export function AdminPlansPanel({
  activeRole,
  actor,
  cmsBooks,
  categories,
  plans,
  onSaveCategory,
  onReorderCategories,
  onDeleteCategory,
  onSavePlan,
  onReviewPlan,
  onDeletePlan,
  onUploadMedia,
}: AdminPlansPanelProps) {
  const canEdit = canManagePlanCatalog(activeRole);
  const canReview = canReviewAndPublishPlan(activeRole);
  const canDelete = canDeletePlanCatalog(activeRole);

  const [subTab, setSubTab] = useState<PlansCmsTab>(
    activeRole === 'reviewer' ? 'review' : 'plans'
  );
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);

  // Category Editor State
  const [catDraft, setCatDraft] = useState<Partial<PlanCategoryRecord> & { name: string }>({
    name: '',
    parentId: null,
    description: '',
    colorToken: 'cobalt',
    iconName: 'book',
    displayOrder: 1,
    isActive: true,
  });

  // Plan Builder State
  const [editingPlan, setEditingPlan] = useState<StudyPlanRecord>(
    () => plans[0] ?? createEmptyPlan(actor)
  );
  const [activeDayIdx, setActiveDayIdx] = useState<number>(0);

  // Review Queue State
  const [reviewPlanId, setReviewPlanId] = useState<string>(
    () => plans.find((p) => p.status === 'in_review')?.id ?? plans[0]?.id ?? ''
  );
  const [reviewNotes, setReviewNotes] = useState<string>('');

  const parentCategories = useMemo(
    () =>
      categories
        .filter((c) => !c.isDeleted && !c.parentId)
        .sort((a, b) => a.displayOrder - b.displayOrder),
    [categories]
  );

  const subCategoriesByParent = useMemo(() => {
    const map = new Map<string, PlanCategoryRecord[]>();
    for (const c of categories) {
      if (!c.isDeleted && c.parentId) {
        const list = map.get(c.parentId) ?? [];
        list.push(c);
        map.set(c.parentId, list.sort((a, b) => a.displayOrder - b.displayOrder));
      }
    }
    return map;
  }, [categories]);

  const reviewQueuePlans = useMemo(
    () => plans.filter((p) => p.status === 'in_review' || p.status === 'changes_requested'),
    [plans]
  );

  const selectedReviewPlan =
    plans.find((p) => p.id === reviewPlanId) ?? reviewQueuePlans[0] ?? plans[0] ?? null;

  const notify = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(null), 4000);
  };

  // Category Reorder Helper
  const handleMoveCategory = async (list: PlanCategoryRecord[], idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const reordered = [...list];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    await onReorderCategories(
      reordered.map((c) => c.id),
      actor
    );
    notify(`Updated order for "${moved.name}".`);
  };

  const handleSaveCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !catDraft.name.trim()) return;
    setBusyMsg('Saving category…');
    try {
      const saved = await onSaveCategory(catDraft, actor);
      setCatDraft({
        name: '',
        parentId: null,
        description: '',
        colorToken: 'cobalt',
        iconName: 'book',
        displayOrder: parentCategories.length + 1,
        isActive: true,
      });
      notify(`Saved ${saved.parentId ? 'Sub-Category' : 'Category'} "${saved.name}".`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save category.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handlePlanFileUpload = async (
    file: File,
    target: 'cover' | 'introVideo' | { dayIndex: number }
  ) => {
    setBusyMsg(`Uploading ${file.name}…`);
    try {
      const uploaded = await onUploadMedia(file, editingPlan.id);
      if (target === 'cover') {
        setEditingPlan((prev) => ({ ...prev, coverImageUrl: uploaded.mediaUrl }));
      } else if (target === 'introVideo') {
        setEditingPlan((prev) => ({ ...prev, introVideoUrl: uploaded.mediaUrl, hasVideo: true }));
      } else {
        setEditingPlan((prev) => ({
          ...prev,
          hasVideo: true,
          days: prev.days.map((d, idx) =>
            idx === target.dayIndex ? { ...d, explanationVideoUrl: uploaded.mediaUrl } : d
          ),
        }));
      }
      notify(`Uploaded "${file.name}" (${Math.round(uploaded.byteSize / 1024)} KB).`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Media upload failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const activeDay: PlanDayRecord | undefined = editingPlan.days[activeDayIdx] ?? editingPlan.days[0];

  const handleAddDay = () => {
    const nowIso = new Date().toISOString();
    const nextNum = editingPlan.days.length + 1;
    const newDay: PlanDayRecord = {
      id: `${editingPlan.id}-day-${nextNum}-${Date.now().toString(36)}`,
      planId: editingPlan.id,
      dayNumber: nextNum,
      title: `Day ${nextNum} Study Session`,
      subtitle: '',
      commentaryText: '',
      explanationVideoUrl: '',
      videoDurationSec: 0,
      authorNote: '',
      estimatedMinutes: 5,
      versionNumber: 1,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [],
    };
    setEditingPlan((prev) => ({
      ...prev,
      durationDays: Math.max(prev.durationDays, nextNum),
      days: [...prev.days, newDay],
    }));
    setActiveDayIdx(editingPlan.days.length);
  };

  const handleAddDayItem = (itemType: PlanDayItemType) => {
    if (!activeDay) return;
    const nowIso = new Date().toISOString();
    const defaultBook = cmsBooks[0];
    const defaultChap = defaultBook?.chapters[0];
    const defaultClause = defaultChap?.clauses[0];
    const newItem: PlanDayItemRecord = {
      id: `${activeDay.id}-item-${Date.now().toString(36)}`,
      planDayId: activeDay.id,
      planId: editingPlan.id,
      itemOrder: activeDay.items.length + 1,
      itemType,
      title:
        itemType === 'video_commentary'
          ? 'Explanation Video & Commentary'
          : itemType === 'case_law'
            ? 'Landmark Case Law Analysis'
            : itemType === 'ambedkar_book'
              ? 'Dr. B.R. Ambedkar Book Reading'
              : itemType === 'law_section'
                ? 'Statutory Law Section'
                : 'Constitution Article Reading',
      subtitle: '',
      bookId: defaultBook?.id ?? 'india-constitution',
      chapterId: defaultChap?.id ?? 'in-part3',
      clauseId: defaultClause?.id ?? '',
      articleRef: defaultClause?.number ?? '',
      caseName: '',
      legalSections: '',
      previousContext: '',
      legalIssues: '',
      resolution: '',
      readingText: defaultClause?.text.en ?? '',
      videoUrl: itemType === 'video_commentary' ? activeDay.explanationVideoUrl : undefined,
      durationMinutes: 4,
      isDeleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setEditingPlan((prev) => ({
      ...prev,
      days: prev.days.map((d, idx) =>
        idx === activeDayIdx ? { ...d, items: [...d.items, newItem] } : d
      ),
    }));
  };

  const updateActiveDayItem = (itemIndex: number, patch: Partial<PlanDayItemRecord>) => {
    setEditingPlan((prev) => ({
      ...prev,
      days: prev.days.map((d, idx) =>
        idx === activeDayIdx
          ? {
              ...d,
              items: d.items.map((it, iIdx) => (iIdx === itemIndex ? { ...it, ...patch } : it)),
            }
          : d
      ),
    }));
  };

  const removeActiveDayItem = (itemIndex: number) => {
    setEditingPlan((prev) => ({
      ...prev,
      days: prev.days.map((d, idx) =>
        idx === activeDayIdx
          ? { ...d, items: d.items.filter((_, iIdx) => iIdx !== itemIndex) }
          : d
      ),
    }));
  };

  const handleSavePlanWithStatus = async (targetStatus: PlanStatus) => {
    if (!editingPlan.title.trim()) {
      notify('Please enter a Plan title before saving.');
      return;
    }
    setBusyMsg(`Saving plan as ${targetStatus}…`);
    try {
      const saved = await onSavePlan({ ...editingPlan, status: targetStatus }, actor);
      setEditingPlan(saved);
      notify(`Saved "${saved.title}" (${saved.status}).`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save plan.');
    } finally {
      setBusyMsg(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Sub-Tab Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h1 className="font-display text-lg font-bold text-slate-950">
            Plans &amp; Categories Studio
          </h1>
          <p className="text-xs text-slate-500">
            Manage dynamic 2-level Categories, Video/Case-Law Plans, Day Flows, and Reviewer Approvals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => setSubTab('plans')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-bold transition cursor-pointer ${
              subTab === 'plans' ? 'bg-white text-[#2563EB] shadow-sm' : 'text-slate-600'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Plans Builder ({plans.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('categories')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-bold transition cursor-pointer ${
              subTab === 'categories' ? 'bg-white text-[#2563EB] shadow-sm' : 'text-slate-600'
            }`}
          >
            <FolderTree className="h-3.5 w-3.5" />
            <span>Categories ({parentCategories.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('review')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-bold transition cursor-pointer ${
              subTab === 'review' ? 'bg-white text-[#2563EB] shadow-sm' : 'text-slate-600'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Review Queue ({reviewQueuePlans.length})</span>
          </button>
        </div>
      </div>

      {(statusBanner || busyMsg) && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-900">
          {busyMsg || statusBanner}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 1: CATEGORY & SUB-CATEGORY MANAGER                              */}
      {/* =================================================================== */}
      {subTab === 'categories' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-950">
                  Category Hierarchy (Parent → Sub-Categories)
                </h2>
                <span className="font-mono text-[11px] text-slate-500">
                  {categories.filter((c) => !c.isDeleted).length} active nodes
                </span>
              </div>

              <div className="space-y-3">
                {parentCategories.map((parent, idx) => {
                  const subs = subCategoriesByParent.get(parent.id) ?? [];
                  return (
                    <div
                      key={parent.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] font-bold uppercase text-blue-600">
                              #{parent.displayOrder} · {parent.colorToken}
                            </span>
                            {!parent.isActive && (
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                Hidden
                              </span>
                            )}
                          </div>
                          <p className="font-display text-sm font-bold text-slate-950">
                            {parent.name}
                          </p>
                          <p className="text-xs text-slate-500">{parent.description}</p>
                        </div>

                        {canEdit && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleMoveCategory(parentCategories, idx, -1)}
                              disabled={idx === 0}
                              aria-label="Move category up"
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleMoveCategory(parentCategories, idx, 1)}
                              disabled={idx === parentCategories.length - 1}
                              aria-label="Move category down"
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setCatDraft(parent)}
                              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-blue-400 cursor-pointer"
                            >
                              Edit
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void onDeleteCategory(parent.id, actor)}
                                aria-label={`Delete ${parent.name}`}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Sub-categories */}
                      <div className="mt-3 space-y-1.5 border-l-2 border-slate-200 pl-3">
                        {subs.map((sub, sIdx) => (
                          <div
                            key={sub.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-slate-900">
                                {sub.name}{' '}
                                {!sub.isActive && (
                                  <span className="text-[10px] font-normal text-slate-400">
                                    (Inactive)
                                  </span>
                                )}
                              </p>
                            </div>
                            {canEdit && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleMoveCategory(subs, sIdx, -1)}
                                  disabled={sIdx === 0}
                                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-500 disabled:opacity-40 cursor-pointer"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleMoveCategory(subs, sIdx, 1)}
                                  disabled={sIdx === subs.length - 1}
                                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-500 disabled:opacity-40 cursor-pointer"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCatDraft(sub)}
                                  className="h-7 rounded border border-slate-200 px-2 text-[11px] font-semibold text-slate-700 cursor-pointer"
                                >
                                  Edit
                                </button>
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={() => void onDeleteCategory(sub.id, actor)}
                                    className="flex h-7 w-7 items-center justify-center rounded border border-rose-200 text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              setCatDraft({
                                name: '',
                                parentId: parent.id,
                                description: '',
                                colorToken: parent.colorToken,
                                iconName: 'book',
                                displayOrder: subs.length + 1,
                                isActive: true,
                              })
                            }
                            className="inline-flex h-7 items-center gap-1 text-[11px] font-bold text-[#2563EB] hover:underline cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            Add Sub-Category under {parent.name}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <form
              onSubmit={(e) => void handleSaveCategorySubmit(e)}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-950">
                  {catDraft.id ? `Edit Category (${catDraft.id})` : 'Create Category / Sub-Category'}
                </h2>
                {catDraft.id && (
                  <button
                    type="button"
                    onClick={() =>
                      setCatDraft({
                        name: '',
                        parentId: null,
                        description: '',
                        colorToken: 'cobalt',
                        iconName: 'book',
                        displayOrder: parentCategories.length + 1,
                        isActive: true,
                      })
                    }
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    + New
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  Parent Category (Leave blank for Top-Level Category)
                </label>
                <select
                  value={catDraft.parentId ?? ''}
                  onChange={(e) =>
                    setCatDraft((prev) => ({
                      ...prev,
                      parentId: e.target.value ? e.target.value : null,
                    }))
                  }
                  disabled={!canEdit}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                >
                  <option value="">None (Main Category)</option>
                  {parentCategories
                    .filter((p) => p.id !== catDraft.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600">Name</label>
                <input
                  type="text"
                  required
                  disabled={!canEdit}
                  value={catDraft.name}
                  onChange={(e) => setCatDraft((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g., Constitutional Law or 365-Day Constitution"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600">Description</label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={catDraft.description ?? ''}
                  onChange={(e) =>
                    setCatDraft((prev) => ({ ...prev, description: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600">Color Theme</label>
                  <select
                    disabled={!canEdit}
                    value={catDraft.colorToken ?? 'cobalt'}
                    onChange={(e) =>
                      setCatDraft((prev) => ({
                        ...prev,
                        colorToken: e.target.value as PlanCategoryColorToken,
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                  >
                    {COLOR_OPTIONS.map((token) => (
                      <option key={token} value={token}>
                        {token}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600">Display Order</label>
                  <input
                    type="number"
                    min={1}
                    disabled={!canEdit}
                    value={catDraft.displayOrder ?? 1}
                    onChange={(e) =>
                      setCatDraft((prev) => ({
                        ...prev,
                        displayOrder: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={catDraft.isActive ?? true}
                  onChange={(e) =>
                    setCatDraft((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                />
                <span>Active (Visible in Mobile App)</span>
              </label>

              {canEdit && (
                <button
                  type="submit"
                  className="h-10 w-full rounded-lg bg-[#2563EB] text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  {catDraft.id ? 'Update Category' : 'Create Category'}
                </button>
              )}
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: PLANS & DAY-BY-DAY FLOW BUILDER                              */}
      {/* =================================================================== */}
      {subTab === 'plans' && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Column: Plan List */}
          <div className="space-y-3 lg:col-span-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-950">All Study Plans</h2>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlan(createEmptyPlan(actor));
                      setActiveDayIdx(0);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Plan
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {plans.map((plan) => {
                  const selected = plan.id === editingPlan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => {
                        setEditingPlan(plan);
                        setActiveDayIdx(0);
                      }}
                      className={`w-full rounded-xl border p-3 text-left transition cursor-pointer ${
                        selected
                          ? 'border-[#2563EB] bg-blue-50/70'
                          : 'border-slate-200 bg-white hover:border-blue-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${STATUS_STYLE[plan.status]}`}
                        >
                          {plan.status.replace('_', ' ')}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-500">
                          {plan.days.length}/{plan.durationDays}d
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-1 font-display text-xs font-bold text-slate-950">
                        {plan.title}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        {plan.authorName} {plan.hasVideo ? '· Video' : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Plan Metadata + Day Flow Editor */}
          <div className="space-y-4 lg:col-span-8">
            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-950">
                    {editingPlan.title || 'Untitled Study Plan'}
                  </h2>
                  <p className="font-mono text-[11px] text-slate-500">
                    ID: {editingPlan.id} · v{editingPlan.versionNumber} · Status: {editingPlan.status}
                  </p>
                </div>

                {canEdit && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSavePlanWithStatus('draft')}
                      className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Save Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSavePlanWithStatus('in_review')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Submit for Review
                    </button>
                    {activeRole === 'admin' && (
                      <button
                        type="button"
                        onClick={() => void handleSavePlanWithStatus('published')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Publish
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void onDeletePlan(editingPlan.id, actor)}
                        aria-label="Delete study plan"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Metadata Fields */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600">Plan Title</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={editingPlan.title}
                    onChange={(e) =>
                      setEditingPlan((prev) => ({ ...prev, title: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600">Subtitle</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={editingPlan.subtitle}
                    onChange={(e) =>
                      setEditingPlan((prev) => ({ ...prev, subtitle: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600">
                      Duration (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      disabled={!canEdit}
                      value={editingPlan.durationDays}
                      onChange={(e) =>
                        setEditingPlan((prev) => ({
                          ...prev,
                          durationDays: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600">
                      Featured Rank
                    </label>
                    <input
                      type="number"
                      min={1}
                      disabled={!canEdit}
                      value={editingPlan.featuredRank}
                      onChange={(e) =>
                        setEditingPlan((prev) => ({
                          ...prev,
                          featuredRank: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600">Description</label>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={editingPlan.description}
                    onChange={(e) =>
                      setEditingPlan((prev) => ({ ...prev, description: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-xs"
                  />
                </div>

                {/* Author Bio */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-600">Author Name</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={editingPlan.authorName}
                    onChange={(e) =>
                      setEditingPlan((prev) => ({ ...prev, authorName: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600">Author Role</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={editingPlan.authorRole}
                    onChange={(e) =>
                      setEditingPlan((prev) => ({ ...prev, authorRole: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>

                {/* Cover Image + Intro Video Upload */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-600">
                    Cover Image URL / Upload
                  </label>
                  <div className="mt-1 flex gap-1.5">
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={editingPlan.coverImageUrl ?? ''}
                      onChange={(e) =>
                        setEditingPlan((prev) => ({ ...prev, coverImageUrl: e.target.value }))
                      }
                      className="h-9 flex-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                    {canEdit && (
                      <label className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                        <Upload className="h-3.5 w-3.5" />
                        <span>Img</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handlePlanFileUpload(f, 'cover');
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600">
                    Intro Video URL / Upload
                  </label>
                  <div className="mt-1 flex gap-1.5">
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={editingPlan.introVideoUrl ?? ''}
                      onChange={(e) =>
                        setEditingPlan((prev) => ({
                          ...prev,
                          introVideoUrl: e.target.value,
                          hasVideo: Boolean(e.target.value.trim()),
                        }))
                      }
                      className="h-9 flex-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                    {canEdit && (
                      <label className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                        <Video className="h-3.5 w-3.5" />
                        <span>MP4</span>
                        <input
                          type="file"
                          accept="video/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handlePlanFileUpload(f, 'introVideo');
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
              </div>

              {/* Dynamic Multi-Select Category & Sub-Category Assignment */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                  Assigned Categories &amp; Sub-Categories
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {parentCategories.map((cat) => {
                    const checked = editingPlan.categoryIds.includes(cat.id);
                    const subs = subCategoriesByParent.get(cat.id) ?? [];
                    return (
                      <div key={cat.id} className="rounded-lg border border-slate-200 bg-white p-2.5">
                        <label className="flex items-center gap-2 text-xs font-bold text-slate-900">
                          <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={checked}
                            onChange={(e) =>
                              setEditingPlan((prev) => ({
                                ...prev,
                                categoryIds: e.target.checked
                                  ? [...prev.categoryIds, cat.id]
                                  : prev.categoryIds.filter((id) => id !== cat.id),
                              }))
                            }
                          />
                          <span>{cat.name}</span>
                        </label>
                        {subs.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-2 pl-5">
                            {subs.map((sub) => {
                              const subChecked = editingPlan.subCategoryIds.includes(sub.id);
                              return (
                                <label
                                  key={sub.id}
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-600"
                                >
                                  <input
                                    type="checkbox"
                                    disabled={!canEdit}
                                    checked={subChecked}
                                    onChange={(e) =>
                                      setEditingPlan((prev) => ({
                                        ...prev,
                                        subCategoryIds: e.target.checked
                                          ? [...prev.subCategoryIds, sub.id]
                                          : prev.subCategoryIds.filter((id) => id !== sub.id),
                                      }))
                                    }
                                  />
                                  <span>{sub.name}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Day-by-Day Flow Builder */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-slate-950">
                    Day-by-Day Flow Builder
                  </h3>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleAddDay}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Day {editingPlan.days.length + 1}
                    </button>
                  )}
                </div>

                {/* Day Selector Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {editingPlan.days.map((d, idx) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setActiveDayIdx(idx)}
                      className={`h-8 shrink-0 rounded-lg px-3 font-mono text-xs font-bold cursor-pointer ${
                        idx === activeDayIdx
                          ? 'bg-[#2563EB] text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      Day {d.dayNumber}
                    </button>
                  ))}
                </div>

                {activeDay && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Day {activeDay.dayNumber} Title
                        </label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={activeDay.title}
                          onChange={(e) =>
                            setEditingPlan((prev) => ({
                              ...prev,
                              days: prev.days.map((d, idx) =>
                                idx === activeDayIdx ? { ...d, title: e.target.value } : d
                              ),
                            }))
                          }
                          className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Explanation Video URL / Upload (MP4)
                        </label>
                        <div className="mt-1 flex gap-1.5">
                          <input
                            type="text"
                            disabled={!canEdit}
                            value={activeDay.explanationVideoUrl ?? ''}
                            onChange={(e) =>
                              setEditingPlan((prev) => ({
                                ...prev,
                                days: prev.days.map((d, idx) =>
                                  idx === activeDayIdx
                                    ? { ...d, explanationVideoUrl: e.target.value }
                                    : d
                                ),
                              }))
                            }
                            placeholder="/media/plans/sample-plan-kesavananda.mp4"
                            className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                          />
                          {canEdit && (
                            <label className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                              <Video className="h-3.5 w-3.5" />
                              <span>Upload</span>
                              <input
                                type="file"
                                accept="video/*"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) void handlePlanFileUpload(f, { dayIndex: activeDayIdx });
                                }}
                              />
                            </label>
                          )}
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-600">
                          Day Commentary / Legal Explanation
                        </label>
                        <textarea
                          rows={3}
                          disabled={!canEdit}
                          value={activeDay.commentaryText}
                          onChange={(e) =>
                            setEditingPlan((prev) => ({
                              ...prev,
                              days: prev.days.map((d, idx) =>
                                idx === activeDayIdx ? { ...d, commentaryText: e.target.value } : d
                              ),
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs"
                        />
                      </div>
                    </div>

                    {activeDay.explanationVideoUrl && (
                      <video
                        src={activeDay.explanationVideoUrl}
                        controls
                        className="aspect-video max-h-48 w-full rounded-lg bg-black object-contain"
                      />
                    )}

                    {/* Dynamic Content Linker Items */}
                    <div className="space-y-2 border-t border-slate-200 pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-800">
                          Daily Linked Items ({activeDay.items.length})
                        </p>
                        {canEdit && (
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                ['video_commentary', '+ Video Commentary'],
                                ['constitution_article', '+ Constitution Article'],
                                ['law_section', '+ Law Section'],
                                ['ambedkar_book', '+ Ambedkar Book'],
                                ['case_law', '+ Case Law'],
                              ] as Array<[PlanDayItemType, string]>
                            ).map(([type, label]) => (
                              <button
                                key={type}
                                type="button"
                                onClick={() => handleAddDayItem(type)}
                                className="h-7 rounded border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:border-blue-400 cursor-pointer"
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {activeDay.items.map((item, iIdx) => {
                        const linkedBook = cmsBooks.find((b) => b.id === item.bookId);
                        const linkedChapter = linkedBook?.chapters.find(
                          (c) => c.id === item.chapterId
                        );
                        return (
                          <div
                            key={item.id}
                            className="rounded-lg border border-slate-200 bg-white p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] font-bold uppercase text-blue-600">
                                #{iIdx + 1} · {item.itemType.replace('_', ' ')}
                              </span>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => removeActiveDayItem(iIdx)}
                                  className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                                >
                                  Remove
                                </button>
                              )}
                            </div>

                            <div className="grid gap-2 sm:grid-cols-2">
                              <input
                                type="text"
                                disabled={!canEdit}
                                value={item.title}
                                onChange={(e) =>
                                  updateActiveDayItem(iIdx, { title: e.target.value })
                                }
                                placeholder="Item title"
                                className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                              />
                              <input
                                type="text"
                                disabled={!canEdit}
                                value={item.articleRef}
                                onChange={(e) =>
                                  updateActiveDayItem(iIdx, { articleRef: e.target.value })
                                }
                                placeholder="Article / Section Ref"
                                className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                              />
                            </div>

                            {/* Dynamic Book / Chapter / Clause Selector */}
                            <div className="grid gap-2 sm:grid-cols-3">
                              <select
                                disabled={!canEdit}
                                value={item.bookId}
                                onChange={(e) => {
                                  const nextBook = cmsBooks.find((b) => b.id === e.target.value);
                                  const nextChap = nextBook?.chapters[0];
                                  updateActiveDayItem(iIdx, {
                                    bookId: e.target.value,
                                    chapterId: nextChap?.id ?? '',
                                    clauseId: nextChap?.clauses[0]?.id ?? '',
                                  });
                                }}
                                className="h-8 rounded border border-slate-300 bg-white px-2 text-[11px]"
                              >
                                {cmsBooks.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.shortTitle}
                                  </option>
                                ))}
                              </select>

                              <select
                                disabled={!canEdit}
                                value={item.chapterId}
                                onChange={(e) => {
                                  const nextChap = linkedBook?.chapters.find(
                                    (c) => c.id === e.target.value
                                  );
                                  updateActiveDayItem(iIdx, {
                                    chapterId: e.target.value,
                                    clauseId: nextChap?.clauses[0]?.id ?? '',
                                  });
                                }}
                                className="h-8 rounded border border-slate-300 bg-white px-2 text-[11px]"
                              >
                                {(linkedBook?.chapters ?? []).map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.number}: {c.title.en}
                                  </option>
                                ))}
                              </select>

                              <select
                                disabled={!canEdit}
                                value={item.clauseId}
                                onChange={(e) => {
                                  const nextClause = linkedChapter?.clauses.find(
                                    (cl) => cl.id === e.target.value
                                  );
                                  updateActiveDayItem(iIdx, {
                                    clauseId: e.target.value,
                                    readingText: item.readingText || nextClause?.text.en || '',
                                  });
                                }}
                                className="h-8 rounded border border-slate-300 bg-white px-2 text-[11px]"
                              >
                                {(linkedChapter?.clauses ?? []).map((cl) => (
                                  <option key={cl.id} value={cl.id}>
                                    {cl.number}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {item.itemType === 'case_law' && (
                              <div className="grid gap-2 sm:grid-cols-2">
                                <input
                                  type="text"
                                  disabled={!canEdit}
                                  value={item.caseName}
                                  onChange={(e) =>
                                    updateActiveDayItem(iIdx, { caseName: e.target.value })
                                  }
                                  placeholder="Case Name (e.g., Kesavananda Bharati v. State of Kerala)"
                                  className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                                />
                                <input
                                  type="text"
                                  disabled={!canEdit}
                                  value={item.legalSections}
                                  onChange={(e) =>
                                    updateActiveDayItem(iIdx, { legalSections: e.target.value })
                                  }
                                  placeholder="Legal Sections / Articles Cited"
                                  className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                                />
                                <textarea
                                  rows={2}
                                  disabled={!canEdit}
                                  value={item.previousContext}
                                  onChange={(e) =>
                                    updateActiveDayItem(iIdx, { previousContext: e.target.value })
                                  }
                                  placeholder="Previous Case Background"
                                  className="rounded border border-slate-300 p-2 text-xs"
                                />
                                <textarea
                                  rows={2}
                                  disabled={!canEdit}
                                  value={item.resolution}
                                  onChange={(e) =>
                                    updateActiveDayItem(iIdx, { resolution: e.target.value })
                                  }
                                  placeholder="Final Resolution / Supreme Court Judgment"
                                  className="rounded border border-slate-300 p-2 text-xs"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: PLANS REVIEW QUEUE (REVIEWER & ADMIN)                        */}
      {/* =================================================================== */}
      {subTab === 'review' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-2.5 lg:col-span-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="mb-3 font-display text-sm font-bold text-slate-950">
                Submitted Plans Queue ({reviewQueuePlans.length})
              </h2>
              {reviewQueuePlans.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No plans pending review. All submitted tracks are published.
                </p>
              ) : (
                <div className="space-y-2">
                  {reviewQueuePlans.map((plan) => (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => {
                        setReviewPlanId(plan.id);
                        setReviewNotes(plan.reviewNotes);
                      }}
                      className={`w-full rounded-xl border p-3 text-left cursor-pointer ${
                        selectedReviewPlan?.id === plan.id
                          ? 'border-[#2563EB] bg-blue-50/70'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${STATUS_STYLE[plan.status]}`}
                      >
                        {plan.status.replace('_', ' ')}
                      </span>
                      <p className="mt-1 font-display text-xs font-bold text-slate-950">
                        {plan.title}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        By {plan.createdByEmail || plan.authorName} · {plan.days.length} days
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-8">
            {selectedReviewPlan ? (
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${STATUS_STYLE[selectedReviewPlan.status]}`}
                    >
                      {selectedReviewPlan.status.replace('_', ' ')}
                    </span>
                    <h3 className="mt-1.5 font-display text-lg font-bold text-slate-950">
                      {selectedReviewPlan.title}
                    </h3>
                    <p className="text-xs text-slate-600">{selectedReviewPlan.description}</p>
                  </div>
                </div>

                {selectedReviewPlan.introVideoUrl && (
                  <div>
                    <p className="mb-1.5 font-mono text-[11px] font-bold uppercase text-slate-500">
                      Intro Explanation Video Check
                    </p>
                    <video
                      src={selectedReviewPlan.introVideoUrl}
                      controls
                      className="aspect-video max-h-56 w-full rounded-xl bg-black object-contain"
                    />
                  </div>
                )}

                <div className="space-y-2.5">
                  <p className="font-mono text-[11px] font-bold uppercase text-slate-500">
                    Authored Days ({selectedReviewPlan.days.length})
                  </p>
                  {selectedReviewPlan.days.map((d) => (
                    <div key={d.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="font-display text-xs font-bold text-slate-950">
                        Day {d.dayNumber}: {d.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-600">{d.commentaryText}</p>
                      {d.explanationVideoUrl && (
                        <video
                          src={d.explanationVideoUrl}
                          controls
                          className="mt-2 aspect-video max-h-40 w-full rounded-lg bg-black object-contain"
                        />
                      )}
                    </div>
                  ))}
                </div>

                {canReview && (
                  <div className="space-y-3 border-t border-slate-200 pt-4">
                    <label className="block text-xs font-bold text-slate-700">
                      Reviewer Notes
                    </label>
                    <textarea
                      rows={2}
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      placeholder="Add editorial or citation feedback…"
                      className="w-full rounded-lg border border-slate-300 p-2.5 text-xs"
                    />
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          void onReviewPlan(
                            selectedReviewPlan.id,
                            'published',
                            reviewNotes || 'Approved and published by reviewer.',
                            actor
                          ).then(() =>
                            notify(`Published "${selectedReviewPlan.title}" to Mobile App!`)
                          )
                        }
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Approve &amp; Publish
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void onReviewPlan(
                            selectedReviewPlan.id,
                            'changes_requested',
                            reviewNotes || 'Please verify citations and video audio levels.',
                            actor
                          ).then(() =>
                            notify(`Returned "${selectedReviewPlan.title}" for revisions.`)
                          )
                        }
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-4 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        Request Changes
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
