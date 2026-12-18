import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BellRing,
  CheckCircle2,
  Clock,
  Copy,
  FileAudio,
  Film,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { StaffActor } from '../../hooks/useBackendStore';
import type {
  CmsBook,
  CmsNotificationRecord,
  DailySpotlightRecord,
  DailySpotlightStatus,
  SpotlightFrameRecord,
  SpotlightFrameType,
  StaffRole,
} from '../../types/backend';
import { canCreateOrEditBook, canPublishOrReviewBook } from '../../utils/rbacLogic';

interface AdminSpotlightPanelProps {
  activeRole: StaffRole;
  actor: StaffActor;
  cmsBooks: CmsBook[];
  spotlights: DailySpotlightRecord[];
  todaySpotlight: DailySpotlightRecord | null;
  cmsNotifications: CmsNotificationRecord[];
  onSaveSpotlight: (
    spotlight: DailySpotlightRecord,
    actor: StaffActor
  ) => Promise<DailySpotlightRecord>;
  onDeleteSpotlight: (spotlightId: string, actor: StaffActor) => Promise<void>;
  onUploadMedia: (
    file: File,
    options?: { spotlightId?: string; frameId?: string }
  ) => Promise<{
    assetId: string;
    mediaUrl: string;
    publicUrl: string;
    mimeType: string;
    byteSize: number;
  }>;
  onTriggerReminder: (slot: '00:00' | '06:00') => Promise<CmsNotificationRecord | null>;
}

const FRAME_TYPE_OPTIONS: { value: SpotlightFrameType; label: string }[] = [
  { value: 'overview', label: '01 · Opening Spotlight' },
  { value: 'video', label: 'Video Frame (MP4 / WebM)' },
  { value: 'long_definition', label: 'Long Definition & Meaning' },
  { value: 'actual_article', label: 'Actual Article Text' },
  { value: 'current_situation', label: 'Current Situation & Civic Action' },
  { value: 'custom', label: 'Custom Text / Media Frame' },
];

function todayLocalDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function createEmptyFrame(
  spotlightId: string,
  frameType: SpotlightFrameType,
  order: number
): SpotlightFrameRecord {
  const nowIso = new Date().toISOString();
  const defaultTitles: Record<SpotlightFrameType, string> = {
    overview: 'Today’s Constitutional Spotlight',
    video: 'Constitutional Spotlight Video Brief',
    long_definition: 'Long Definition & Deep Meaning of This Article',
    actual_article: 'Actual Constitutional Text',
    current_situation: 'How This Article Helps Us Today',
    custom: 'Additional Constitutional Insight',
  };
  return {
    id: `${spotlightId}-f-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    spotlightId,
    frameOrder: order,
    frameType,
    kicker: FRAME_TYPE_OPTIONS.find((opt) => opt.value === frameType)?.label ?? 'Spotlight Frame',
    title: defaultTitles[frameType],
    bodyText: '',
    actionDoNow: '',
    actionCanDo: '',
    actionWillDo: '',
    currentContext: '',
    mediaUrl: frameType === 'video' ? '/media/sample-spotlight-intro.mp4' : '',
    mediaMimeType: frameType === 'video' ? 'video/mp4' : '',
    audioUrl: '',
    durationSec: frameType === 'video' ? 2 : 60,
    versionNumber: 1,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function buildNewSpotlightTemplate(creatorEmail: string): DailySpotlightRecord {
  const nowIso = new Date().toISOString();
  const id = `spotlight-${Date.now().toString(36)}`;
  const types: SpotlightFrameType[] = [
    'overview',
    'video',
    'long_definition',
    'actual_article',
    'current_situation',
    'video',
  ];
  return {
    id,
    spotlightDate: todayLocalDateStr(),
    title: 'New Daily Constitution Spotlight',
    subtitle: 'Scrollable vertical story with video, long meaning, article text, and civic action.',
    articleNumber: 'Article 14',
    bookId: 'constitution-india',
    chapterId: 'ind-preamble-rights',
    clauseId: 'ind-art-21',
    status: 'published',
    autoRenderDaily: true,
    notifyTimeMidnight: true,
    notifyTimeMorning: true,
    versionNumber: 1,
    isDeleted: false,
    createdByEmail: creatorEmail,
    createdAt: nowIso,
    updatedAt: nowIso,
    frames: types.map((t, idx) => createEmptyFrame(id, t, idx + 1)),
  };
}

export function AdminSpotlightPanel({
  activeRole,
  actor,
  cmsBooks,
  spotlights,
  todaySpotlight,
  cmsNotifications,
  onSaveSpotlight,
  onDeleteSpotlight,
  onUploadMedia,
  onTriggerReminder,
}: AdminSpotlightPanelProps) {
  const canEdit = canCreateOrEditBook(activeRole);
  const canPublish = canPublishOrReviewBook(activeRole);

  const [selectedId, setSelectedId] = useState<string>(
    () => todaySpotlight?.id ?? spotlights[0]?.id ?? ''
  );
  const [draft, setDraft] = useState<DailySpotlightRecord | null>(
    () => todaySpotlight ?? spotlights[0] ?? null
  );
  const [saving, setSaving] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!draft && (todaySpotlight || spotlights[0])) {
      const initial = todaySpotlight ?? spotlights[0];
      setSelectedId(initial.id);
      setDraft(structuredClone(initial));
    }
  }, [draft, spotlights, todaySpotlight]);

  const handleSelectSpotlight = (spot: DailySpotlightRecord) => {
    setSelectedId(spot.id);
    setDraft(structuredClone(spot));
    setStatusMessage(null);
    setErrorMessage(null);
  };

  const handleCreateNew = () => {
    const fresh = buildNewSpotlightTemplate(actor.email);
    setSelectedId(fresh.id);
    setDraft(fresh);
    setStatusMessage('Created a 6-frame Daily Spotlight workflow draft. Customize and click Save & Publish.');
    setErrorMessage(null);
  };

  const handleDuplicateForToday = () => {
    if (!draft) return;
    const nowIso = new Date().toISOString();
    const newId = `spotlight-${todayLocalDateStr()}-${Date.now().toString(36).slice(-4)}`;
    const cloned: DailySpotlightRecord = {
      ...structuredClone(draft),
      id: newId,
      spotlightDate: todayLocalDateStr(),
      title: `${draft.title} (${todayLocalDateStr()})`,
      status: canPublish ? 'published' : 'draft',
      createdAt: nowIso,
      updatedAt: nowIso,
      frames: draft.frames.map((f, idx) => ({
        ...f,
        id: `${newId}-f-${idx + 1}`,
        spotlightId: newId,
        frameOrder: idx + 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
    };
    setSelectedId(cloned.id);
    setDraft(cloned);
    setStatusMessage('Cloned spotlight for today’s date. Click Save & Publish to activate.');
  };

  const handleSave = async () => {
    if (!draft || !canEdit) return;
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const normalized: DailySpotlightRecord = {
        ...draft,
        frames: draft.frames.map((f, idx) => ({
          ...f,
          spotlightId: draft.id,
          frameOrder: idx + 1,
        })),
      };
      const saved = await onSaveSpotlight(normalized, actor);
      setDraft(structuredClone(saved));
      setSelectedId(saved.id);
      setStatusMessage(
        `Saved "${saved.title}" (${saved.frames.length} frames) to Supabase & live Mobile Spotlight.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save spotlight.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canPublish) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onDeleteSpotlight(id, actor);
      const remaining = spotlights.filter((s) => s.id !== id);
      if (remaining[0]) {
        setSelectedId(remaining[0].id);
        setDraft(structuredClone(remaining[0]));
      } else {
        setDraft(null);
      }
      setStatusMessage('Spotlight removed.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete spotlight.');
    }
  };

  const updateFrame = (frameId: string, patch: Partial<SpotlightFrameRecord>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        frames: prev.frames.map((f) => (f.id === frameId ? { ...f, ...patch } : f)),
      };
    });
  };

  const moveFrame = (index: number, delta: -1 | 1) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const target = index + delta;
      if (target < 0 || target >= prev.frames.length) return prev;
      const copy = [...prev.frames];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return {
        ...prev,
        frames: copy.map((f, idx) => ({ ...f, frameOrder: idx + 1 })),
      };
    });
  };

  const addFrame = (frameType: SpotlightFrameType) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const nextFrame = createEmptyFrame(prev.id, frameType, prev.frames.length + 1);
      return {
        ...prev,
        frames: [...prev.frames, nextFrame],
      };
    });
  };

  const removeFrame = (frameId: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const filtered = prev.frames.filter((f) => f.id !== frameId);
      return {
        ...prev,
        frames: filtered.map((f, idx) => ({ ...f, frameOrder: idx + 1 })),
      };
    });
  };

  const handleUploadFrameFile = async (
    frameId: string,
    kind: 'video' | 'audio',
    file: File | undefined
  ) => {
    if (!file || !draft) return;
    const key = `${frameId}-${kind}`;
    setUploadingKey(key);
    setErrorMessage(null);
    try {
      const uploaded = await onUploadMedia(file, {
        spotlightId: draft.id,
        frameId,
      });
      if (kind === 'video') {
        updateFrame(frameId, {
          mediaUrl: uploaded.mediaUrl,
          mediaMimeType: uploaded.mimeType,
        });
      } else {
        updateFrame(frameId, {
          audioUrl: uploaded.mediaUrl,
        });
      }
      setStatusMessage(
        `Uploaded ${file.name} (${Math.round(uploaded.byteSize / 1024)} KB) to Supabase Storage.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Automation & Daily Reminder Control Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-blue-600">
              <Sparkles className="h-4 w-4 text-amber-500" />
              <span>Daily Constitution Spotlight Studio</span>
            </div>
            <h1 className="mt-1 font-display text-xl font-bold text-slate-950">
              Vertical Scrollable Spotlight Builder &amp; Midnight Auto-Reminders
            </h1>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-600">
              Build full-screen scrollable Spotlights (Opening Hero &rarr; Video &rarr; Long Definition &rarr; Actual Article &rarr; Current Situation &rarr; Video). Auto-render keeps Today’s Spotlight live daily while CMS reminders fire at 12:00 AM midnight and 06:00 AM.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onTriggerReminder('00:00')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <BellRing className="h-3.5 w-3.5 text-amber-600" />
              Trigger 12:00 AM Reminder
            </button>
            <button
              type="button"
              onClick={() => void onTriggerReminder('06:00')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Clock className="h-3.5 w-3.5 text-blue-600" />
              Trigger 06:00 AM Check
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={handleCreateNew}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                New Daily Spotlight
              </button>
            )}
          </div>
        </div>

        {/* Live Status & Notification Summary Row */}
        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
              Active Today in Mobile App
            </p>
            <p className="mt-1 truncate text-xs font-bold text-slate-950">
              {todaySpotlight?.title ?? 'Sample Article 21 Spotlight'}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              {todaySpotlight?.spotlightDate ?? todayLocalDateStr()} · {todaySpotlight?.frames.length ?? 6} frames
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
              Daily Reminder Schedule
            </p>
            <p className="mt-1 text-xs font-bold text-slate-950">
              12:00 AM Midnight &amp; 06:00 AM Auto-Check
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {cmsNotifications.filter((n) => !n.isRead).length} unread reminder(s) in CMS bell
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
              Sample Video &amp; Media Storage
            </p>
            <p className="mt-1 text-xs font-bold text-slate-950">
              Supabase S3 (&ldquo;Constitution Files&rdquo;)
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              2 playable MP4 sample videos ready for preview
            </p>
          </div>
        </div>
      </section>

      {statusMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800"
        >
          {errorMessage}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Spotlight Catalog */}
        <aside className="space-y-3 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="font-display text-sm font-bold text-slate-950">
              Saved Spotlights ({spotlights.length})
            </h2>
            <div className="mt-3 space-y-2">
              {spotlights.map((spot) => {
                const isSelected = selectedId === spot.id;
                return (
                  <button
                    key={spot.id}
                    type="button"
                    onClick={() => handleSelectSpotlight(spot)}
                    className={`w-full rounded-lg border p-3 text-left transition cursor-pointer ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold text-blue-700 tabular-nums">
                        {spot.spotlightDate} · {spot.articleNumber}
                      </span>
                      <span className="font-mono text-[10px] font-semibold uppercase text-slate-500">
                        {spot.status}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs font-bold text-slate-950">{spot.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {spot.frames.length} scrollable frame(s)
                      {spot.autoRenderDaily ? ' · Auto-render daily' : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Right Column: Spotlight Metadata + Ordered Frames Builder */}
        <div className="space-y-5 lg:col-span-8">
          {draft ? (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-950">
                      Spotlight Details &amp; Auto-Render Schedule
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      ID: <span className="font-mono">{draft.id}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={handleDuplicateForToday}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Clone for Today
                      </button>
                    )}
                    {canPublish && draft.id !== 'spotlight-article-21-sample' && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(draft.id)}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSave()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                      >
                        {saving ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Save &amp; Publish
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700">
                      Spotlight Headline
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        Article / Topic Label
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={draft.articleNumber}
                        onChange={(e) => setDraft({ ...draft, articleNumber: e.target.value })}
                        className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        Scheduled Date
                      </label>
                      <input
                        type="date"
                        disabled={!canEdit}
                        value={draft.spotlightDate}
                        onChange={(e) => setDraft({ ...draft, spotlightDate: e.target.value })}
                        className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700">
                      Card Subtitle / Summary
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={draft.subtitle}
                      onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700">
                      Linked Book for Full Reading
                    </label>
                    <select
                      disabled={!canEdit}
                      value={draft.bookId}
                      onChange={(e) => setDraft({ ...draft, bookId: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                    >
                      {cmsBooks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.shortTitle}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700">
                      Publication Status
                    </label>
                    <select
                      disabled={!canPublish}
                      value={draft.status}
                      onChange={(e) =>
                        setDraft({ ...draft, status: e.target.value as DailySpotlightStatus })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                    >
                      <option value="published">Published (Live in Studio)</option>
                      <option value="draft">Draft</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                </div>

                {/* Automation Toggles */}
                <div className="mt-4 flex flex-wrap gap-4 border-t border-slate-100 pt-3.5 text-xs">
                  <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={draft.autoRenderDaily}
                      onChange={(e) => setDraft({ ...draft, autoRenderDaily: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    Auto-render daily on mobile Studio card
                  </label>
                  <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={draft.notifyTimeMidnight}
                      onChange={(e) =>
                        setDraft({ ...draft, notifyTimeMidnight: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    12:00 AM Midnight CMS notification
                  </label>
                  <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={draft.notifyTimeMorning}
                      onChange={(e) =>
                        setDraft({ ...draft, notifyTimeMorning: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    06:00 AM Morning follow-up alert
                  </label>
                </div>
              </div>

              {/* Ordered Scrollable Frames Builder */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-slate-950">
                    Scrollable Full-Screen Frames ({draft.frames.length})
                  </h3>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {FRAME_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => addFrame(opt.value)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Plus className="h-3 w-3 text-blue-600" />
                          {opt.label.replace('01 · ', '')}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {draft.frames.map((frame, idx) => (
                  <div
                    key={frame.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs font-bold tabular-nums text-blue-700">
                          Frame {String(idx + 1).padStart(2, '0')}
                        </span>
                        <select
                          disabled={!canEdit}
                          value={frame.frameType}
                          onChange={(e) =>
                            updateFrame(frame.id, {
                              frameType: e.target.value as SpotlightFrameType,
                            })
                          }
                          className="h-8 rounded-lg border border-slate-300 bg-slate-50 px-2 text-xs font-semibold text-slate-800"
                        >
                          {FRAME_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveFrame(idx, -1)}
                            aria-label="Move frame up"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draft.frames.length - 1}
                            onClick={() => moveFrame(idx, 1)}
                            aria-label="Move frame down"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeFrame(frame.id)}
                            aria-label="Remove frame"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Kicker / Section Label
                        </label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={frame.kicker}
                          onChange={(e) => updateFrame(frame.id, { kicker: e.target.value })}
                          className="mt-1 h-8 w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Frame Title
                        </label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={frame.title}
                          onChange={(e) => updateFrame(frame.id, { title: e.target.value })}
                          className="mt-1 h-8 w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-600">
                          {frame.frameType === 'long_definition'
                            ? 'Long Definition & Deep Meaning (Full Scrollable Text)'
                            : frame.frameType === 'actual_article'
                              ? 'Verbatim Constitutional Article Text'
                              : 'Body Text / Narrative Description'}
                        </label>
                        <textarea
                          rows={frame.frameType === 'long_definition' ? 6 : 3}
                          disabled={!canEdit}
                          value={frame.bodyText}
                          onChange={(e) => updateFrame(frame.id, { bodyText: e.target.value })}
                          placeholder="Enter long text, verbatim article, or frame notes..."
                          className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-xs leading-relaxed"
                        />
                      </div>

                      {frame.frameType === 'current_situation' && (
                        <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:col-span-2 sm:grid-cols-2">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-amber-800">
                              In the Current Situation
                            </label>
                            <textarea
                              rows={2}
                              disabled={!canEdit}
                              value={frame.currentContext}
                              onChange={(e) =>
                                updateFrame(frame.id, { currentContext: e.target.value })
                              }
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-blue-800">
                              What We Have To Do
                            </label>
                            <textarea
                              rows={2}
                              disabled={!canEdit}
                              value={frame.actionDoNow}
                              onChange={(e) =>
                                updateFrame(frame.id, { actionDoNow: e.target.value })
                              }
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-emerald-800">
                              What We Can Do
                            </label>
                            <textarea
                              rows={2}
                              disabled={!canEdit}
                              value={frame.actionCanDo}
                              onChange={(e) =>
                                updateFrame(frame.id, { actionCanDo: e.target.value })
                              }
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-purple-800">
                              What We Will Do
                            </label>
                            <textarea
                              rows={2}
                              disabled={!canEdit}
                              value={frame.actionWillDo}
                              onChange={(e) =>
                                updateFrame(frame.id, { actionWillDo: e.target.value })
                              }
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                            />
                          </div>
                        </div>
                      )}

                      {/* Video Media Upload + Sample Preset */}
                      {(frame.frameType === 'video' ||
                        frame.frameType === 'overview' ||
                        frame.frameType === 'custom') && (
                        <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                              <Film className="h-3.5 w-3.5 text-blue-600" />
                              Video File (MP4 / WebM)
                            </span>
                            {canEdit && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateFrame(frame.id, {
                                      mediaUrl: '/media/sample-spotlight-intro.mp4',
                                      mediaMimeType: 'video/mp4',
                                    })
                                  }
                                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                  Use Sample Video
                                </button>
                                <label className="inline-flex cursor-pointer items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-blue-700">
                                  {uploadingKey === `${frame.id}-video` ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Upload className="h-3 w-3" />
                                  )}
                                  Upload Video
                                  <input
                                    type="file"
                                    accept="video/mp4,video/webm,video/quicktime"
                                    className="hidden"
                                    onChange={(e) =>
                                      void handleUploadFrameFile(
                                        frame.id,
                                        'video',
                                        e.target.files?.[0]
                                      )
                                    }
                                  />
                                </label>
                              </div>
                            )}
                          </div>
                          {frame.mediaUrl && (
                            <video
                              src={frame.mediaUrl}
                              controls
                              playsInline
                              preload="metadata"
                              className="mt-2 h-32 w-full rounded bg-black object-contain"
                            />
                          )}
                        </div>
                      )}

                      {/* Audio Narration File Upload */}
                      <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                            <FileAudio className="h-3.5 w-3.5 text-emerald-600" />
                            Frame Audio (MP3 / WAV / M4A)
                          </span>
                          {canEdit && (
                            <label className="inline-flex cursor-pointer items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-slate-800">
                              {uploadingKey === `${frame.id}-audio` ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Upload className="h-3 w-3" />
                              )}
                              Upload Audio
                              <input
                                type="file"
                                accept="audio/*"
                                className="hidden"
                                onChange={(e) =>
                                  void handleUploadFrameFile(
                                    frame.id,
                                    'audio',
                                    e.target.files?.[0]
                                  )
                                }
                              />
                            </label>
                          )}
                        </div>
                        {frame.audioUrl ? (
                          <audio controls src={frame.audioUrl} className="mt-2 h-9 w-full" />
                        ) : (
                          <p className="mt-2 text-[11px] text-slate-400">
                            Optional: Upload manual narration audio for this frame.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
              <p className="text-sm font-semibold text-slate-700">
                Select a Spotlight or create a new Daily Constitution Spotlight.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
