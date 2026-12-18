import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  PlanCategoryColorToken,
  PlanCategoryRecord,
  PlanDayItemRecord,
  PlanDayItemType,
  PlanDayRecord,
  PlanStatus,
  PlanStudyMode,
  PlansBootstrapPayload,
  StudyPlanRecord,
  UserPlanProgressRecord,
  UserPlanSubscriptionRecord,
} from '../types/backend.ts';
import { getSupabaseAdmin } from './supabaseClient.ts';
import {
  downloadAudioFromSupabaseS3,
  isSupabaseS3Configured,
  sanitizeS3Segment,
  uploadAudioToSupabaseS3,
} from './supabaseS3.ts';

export const ALLOWED_PLAN_MEDIA_MIME_TYPES: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/mp4': '.m4a',
};

export const MAX_PLAN_VIDEO_BYTES = 45 * 1024 * 1024;
export const MAX_PLAN_IMAGE_BYTES = 8 * 1024 * 1024;

interface PlanMediaIndexEntry {
  assetId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  s3Key?: string;
  publicUrl: string;
  createdAt: string;
}

interface PlansFallbackDatabase {
  categories: PlanCategoryRecord[];
  plans: StudyPlanRecord[];
  subscriptions: UserPlanSubscriptionRecord[];
  progress: UserPlanProgressRecord[];
  mediaAssets: Record<string, PlanMediaIndexEntry>;
}

export function sanitizePlanSlugOrId(value: string, fallback = 'plan'): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  return cleaned || `${fallback}-${crypto.randomBytes(4).toString('hex')}`;
}

function normalizeColorToken(raw: unknown): PlanCategoryColorToken {
  if (
    raw === 'emerald' ||
    raw === 'amber' ||
    raw === 'sapphire' ||
    raw === 'rose' ||
    raw === 'slate'
  ) {
    return raw;
  }
  return 'cobalt';
}

function normalizePlanStatus(raw: unknown): PlanStatus {
  if (raw === 'draft' || raw === 'in_review' || raw === 'changes_requested') {
    return raw;
  }
  return 'published';
}

function normalizeItemType(raw: unknown): PlanDayItemType {
  if (
    raw === 'video_commentary' ||
    raw === 'constitution_article' ||
    raw === 'law_section' ||
    raw === 'ambedkar_book' ||
    raw === 'case_law'
  ) {
    return raw;
  }
  return 'constitution_article';
}

import {
  createSeedPlanCategories,
  createSeedStudyPlans,
} from '../data/plansSeedData.ts';

export { createSeedPlanCategories, createSeedStudyPlans };


function normalizeDayItem(
  raw: Partial<PlanDayItemRecord>,
  planId: string,
  planDayId: string,
  index: number,
  nowIso: string
): PlanDayItemRecord {
  return {
    id: sanitizePlanSlugOrId(raw.id || `${planDayId}-item-${index + 1}`, 'item'),
    planDayId,
    planId,
    itemOrder: typeof raw.itemOrder === 'number' && raw.itemOrder > 0 ? raw.itemOrder : index + 1,
    itemType: normalizeItemType(raw.itemType),
    title: String(raw.title ?? `Reading Item ${index + 1}`).trim() || `Reading Item ${index + 1}`,
    subtitle: String(raw.subtitle ?? '').trim(),
    bookId: String(raw.bookId ?? 'india-constitution').trim(),
    chapterId: String(raw.chapterId ?? 'in-part3').trim(),
    clauseId: String(raw.clauseId ?? '').trim(),
    articleRef: String(raw.articleRef ?? '').trim(),
    caseName: String(raw.caseName ?? '').trim(),
    legalSections: String(raw.legalSections ?? '').trim(),
    previousContext: String(raw.previousContext ?? '').trim(),
    legalIssues: String(raw.legalIssues ?? '').trim(),
    resolution: String(raw.resolution ?? '').trim(),
    readingText: String(raw.readingText ?? '').trim(),
    videoUrl: typeof raw.videoUrl === 'string' && raw.videoUrl.trim() ? raw.videoUrl.trim() : undefined,
    audioUrl: typeof raw.audioUrl === 'string' && raw.audioUrl.trim() ? raw.audioUrl.trim() : undefined,
    durationMinutes:
      typeof raw.durationMinutes === 'number' && raw.durationMinutes > 0
        ? Math.round(raw.durationMinutes)
        : 3,
    isDeleted: Boolean(raw.isDeleted),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso,
    updatedAt: nowIso,
  };
}

function normalizeDay(
  raw: Partial<PlanDayRecord>,
  planId: string,
  index: number,
  nowIso: string
): PlanDayRecord {
  const dayNumber = typeof raw.dayNumber === 'number' && raw.dayNumber > 0 ? Math.round(raw.dayNumber) : index + 1;
  const dayId = sanitizePlanSlugOrId(raw.id || `${planId}-day-${dayNumber}`, 'day');
  const items = Array.isArray(raw.items)
    ? raw.items
        .filter((it) => !it.isDeleted)
        .map((it, idx) => normalizeDayItem(it, planId, dayId, idx, nowIso))
        .sort((a, b) => a.itemOrder - b.itemOrder)
    : [];

  return {
    id: dayId,
    planId,
    dayNumber,
    title: String(raw.title ?? `Day ${dayNumber}`).trim() || `Day ${dayNumber}`,
    subtitle: String(raw.subtitle ?? '').trim(),
    commentaryText: String(raw.commentaryText ?? '').trim(),
    explanationVideoUrl:
      typeof raw.explanationVideoUrl === 'string' && raw.explanationVideoUrl.trim()
        ? raw.explanationVideoUrl.trim()
        : undefined,
    videoDurationSec:
      typeof raw.videoDurationSec === 'number' && raw.videoDurationSec >= 0
        ? Math.round(raw.videoDurationSec)
        : 0,
    audioUrl:
      typeof raw.audioUrl === 'string' && raw.audioUrl.trim() ? raw.audioUrl.trim() : undefined,
    authorNote: String(raw.authorNote ?? '').trim(),
    estimatedMinutes:
      typeof raw.estimatedMinutes === 'number' && raw.estimatedMinutes > 0
        ? Math.round(raw.estimatedMinutes)
        : 5,
    versionNumber: typeof raw.versionNumber === 'number' && raw.versionNumber > 0 ? raw.versionNumber : 1,
    isDeleted: Boolean(raw.isDeleted),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso,
    updatedAt: nowIso,
    items,
  };
}

export class PlansStore {
  private readonly fallbackFilePath: string;
  private readonly mediaDir: string;
  private readonly forceLocalFallback: boolean;
  private dbCache: PlansFallbackDatabase | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(options?: {
    fallbackFilePath?: string;
    mediaDir?: string;
    forceLocalFallback?: boolean;
  }) {
    this.fallbackFilePath =
      options?.fallbackFilePath ?? path.resolve(process.cwd(), 'data', 'plans-fallback.json');
    this.mediaDir =
      options?.mediaDir ?? path.resolve(process.cwd(), 'data', 'plan-media');
    this.forceLocalFallback = Boolean(options?.forceLocalFallback);
  }

  private getSupabase() {
    if (this.forceLocalFallback) return null;
    return getSupabaseAdmin();
  }

  private async loadDb(): Promise<PlansFallbackDatabase> {
    if (this.dbCache) return this.dbCache;

    const nowIso = new Date().toISOString();
    try {
      const raw = await fs.readFile(this.fallbackFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PlansFallbackDatabase>;
      this.dbCache = {
        categories:
          Array.isArray(parsed.categories) && parsed.categories.length > 0
            ? parsed.categories
            : createSeedPlanCategories(nowIso),
        plans:
          Array.isArray(parsed.plans) && parsed.plans.length > 0
            ? parsed.plans
            : createSeedStudyPlans(nowIso),
        subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
        progress: Array.isArray(parsed.progress) ? parsed.progress : [],
        mediaAssets: parsed.mediaAssets ?? {},
      };
    } catch {
      this.dbCache = {
        categories: createSeedPlanCategories(nowIso),
        plans: createSeedStudyPlans(nowIso),
        subscriptions: [],
        progress: [],
        mediaAssets: {},
      };
      await this.saveDb();
    }

    const supabase = this.getSupabase();
    if (supabase) {
      try {
        const [catsRes, plansRes, daysRes, itemsRes] = await Promise.all([
          supabase
            .from('plan_categories')
            .select('*')
            .eq('is_deleted', false)
            .order('display_order', { ascending: true }),
          supabase
            .from('plans')
            .select('*')
            .eq('is_deleted', false)
            .order('featured_rank', { ascending: true }),
          supabase
            .from('plan_days')
            .select('*')
            .eq('is_deleted', false)
            .order('day_number', { ascending: true }),
          supabase
            .from('plan_day_items')
            .select('*')
            .eq('is_deleted', false)
            .order('item_order', { ascending: true }),
        ]);

        if (!catsRes.error && Array.isArray(catsRes.data) && catsRes.data.length > 0) {
          this.dbCache.categories = catsRes.data.map((r) => ({
            id: String(r.id),
            parentId: typeof r.parent_id === 'string' && r.parent_id ? r.parent_id : null,
            name: String(r.name ?? ''),
            slug: String(r.slug ?? ''),
            description: String(r.description ?? ''),
            colorToken: normalizeColorToken(r.color_token),
            iconName: String(r.icon_name ?? 'book'),
            coverImageUrl: typeof r.cover_image_url === 'string' ? r.cover_image_url : undefined,
            displayOrder: Number(r.display_order ?? 1),
            isActive: Boolean(r.is_active),
            versionNumber: Number(r.version_number ?? 1),
            isDeleted: Boolean(r.is_deleted),
            createdAt: String(r.created_at ?? nowIso),
            updatedAt: String(r.updated_at ?? nowIso),
          }));
        } else if (!catsRes.error && Array.isArray(catsRes.data) && catsRes.data.length === 0) {
          for (const cat of this.dbCache.categories) {
            await this.persistCategoryToSupabase(cat);
          }
        }

        if (!plansRes.error && Array.isArray(plansRes.data) && plansRes.data.length > 0) {
          const itemsByDay = new Map<string, PlanDayItemRecord[]>();
          for (const ir of itemsRes.data ?? []) {
            const list = itemsByDay.get(String(ir.plan_day_id)) ?? [];
            list.push({
              id: String(ir.id),
              planDayId: String(ir.plan_day_id),
              planId: String(ir.plan_id),
              itemOrder: Number(ir.item_order ?? 1),
              itemType: normalizeItemType(ir.item_type),
              title: String(ir.title ?? ''),
              subtitle: String(ir.subtitle ?? ''),
              bookId: String(ir.book_id ?? ''),
              chapterId: String(ir.chapter_id ?? ''),
              clauseId: String(ir.clause_id ?? ''),
              articleRef: String(ir.article_ref ?? ''),
              caseName: String(ir.case_name ?? ''),
              legalSections: String(ir.legal_sections ?? ''),
              previousContext: String(ir.previous_context ?? ''),
              legalIssues: String(ir.legal_issues ?? ''),
              resolution: String(ir.resolution ?? ''),
              readingText: String(ir.reading_text ?? ''),
              videoUrl: typeof ir.video_url === 'string' && ir.video_url ? ir.video_url : undefined,
              audioUrl: typeof ir.audio_url === 'string' && ir.audio_url ? ir.audio_url : undefined,
              durationMinutes: Number(ir.duration_minutes ?? 3),
              isDeleted: Boolean(ir.is_deleted),
              createdAt: String(ir.created_at ?? nowIso),
              updatedAt: String(ir.updated_at ?? nowIso),
            });
            itemsByDay.set(String(ir.plan_day_id), list);
          }

          const daysByPlan = new Map<string, PlanDayRecord[]>();
          for (const dr of daysRes.data ?? []) {
            const list = daysByPlan.get(String(dr.plan_id)) ?? [];
            const dayId = String(dr.id);
            list.push({
              id: dayId,
              planId: String(dr.plan_id),
              dayNumber: Number(dr.day_number ?? 1),
              title: String(dr.title ?? ''),
              subtitle: String(dr.subtitle ?? ''),
              commentaryText: String(dr.commentary_text ?? ''),
              explanationVideoUrl:
                typeof dr.explanation_video_url === 'string' && dr.explanation_video_url
                  ? dr.explanation_video_url
                  : undefined,
              videoDurationSec: Number(dr.video_duration_sec ?? 0),
              audioUrl: typeof dr.audio_url === 'string' && dr.audio_url ? dr.audio_url : undefined,
              authorNote: String(dr.author_note ?? ''),
              estimatedMinutes: Number(dr.estimated_minutes ?? 5),
              versionNumber: Number(dr.version_number ?? 1),
              isDeleted: Boolean(dr.is_deleted),
              createdAt: String(dr.created_at ?? nowIso),
              updatedAt: String(dr.updated_at ?? nowIso),
              items: (itemsByDay.get(dayId) ?? []).sort((a, b) => a.itemOrder - b.itemOrder),
            });
            daysByPlan.set(String(dr.plan_id), list);
          }

          this.dbCache.plans = plansRes.data.map((pr) => ({
            id: String(pr.id),
            slug: String(pr.slug ?? ''),
            title: String(pr.title ?? ''),
            subtitle: String(pr.subtitle ?? ''),
            description: String(pr.description ?? ''),
            categoryIds: Array.isArray(pr.category_ids) ? (pr.category_ids as string[]) : [],
            subCategoryIds: Array.isArray(pr.sub_category_ids)
              ? (pr.sub_category_ids as string[])
              : [],
            durationDays: Number(pr.duration_days ?? 1),
            coverImageUrl:
              typeof pr.cover_image_url === 'string' && pr.cover_image_url
                ? pr.cover_image_url
                : undefined,
            introVideoUrl:
              typeof pr.intro_video_url === 'string' && pr.intro_video_url
                ? pr.intro_video_url
                : undefined,
            hasVideo: Boolean(pr.has_video),
            hasAudio: Boolean(pr.has_audio),
            authorName: String(pr.author_name ?? ''),
            authorRole: String(pr.author_role ?? ''),
            authorBio: String(pr.author_bio ?? ''),
            featuredRank: Number(pr.featured_rank ?? 0),
            completionCount: Number(pr.completion_count ?? 0),
            status: normalizePlanStatus(pr.status),
            reviewNotes: String(pr.review_notes ?? ''),
            reviewedByEmail: String(pr.reviewed_by_email ?? ''),
            createdByUid: String(pr.created_by_uid ?? 'seed-admin'),
            createdByEmail: String(pr.created_by_email ?? ''),
            versionNumber: Number(pr.version_number ?? 1),
            isDeleted: Boolean(pr.is_deleted),
            createdAt: String(pr.created_at ?? nowIso),
            updatedAt: String(pr.updated_at ?? nowIso),
            days: (daysByPlan.get(String(pr.id)) ?? []).sort((a, b) => a.dayNumber - b.dayNumber),
          }));
        } else if (!plansRes.error && Array.isArray(plansRes.data) && plansRes.data.length === 0) {
          for (const plan of this.dbCache.plans) {
            await this.persistPlanToSupabase(plan);
          }
        }
      } catch {
        // Keep local fallback when Supabase plan tables have not yet been migrated
      }
    }

    return this.dbCache;
  }

  private async saveDb(): Promise<void> {
    if (!this.dbCache) return;
    const json = JSON.stringify(this.dbCache, null, 2);
    this.writeChain = this.writeChain.then(async () => {
      await fs.mkdir(path.dirname(this.fallbackFilePath), { recursive: true });
      const tmp = `${this.fallbackFilePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      await fs.writeFile(tmp, json, 'utf-8');
      await fs.rename(tmp, this.fallbackFilePath);
    });
    await this.writeChain;
  }

  private async persistCategoryToSupabase(cat: PlanCategoryRecord): Promise<void> {
    const supabase = this.getSupabase();
    if (!supabase) return;
    try {
      await supabase.from('plan_categories').upsert(
        {
          id: cat.id,
          parent_id: cat.parentId,
          name: cat.name,
          slug: cat.slug,
          description: cat.description,
          color_token: cat.colorToken,
          icon_name: cat.iconName,
          cover_image_url: cat.coverImageUrl ?? null,
          display_order: cat.displayOrder,
          is_active: cat.isActive,
          version_number: cat.versionNumber,
          is_deleted: cat.isDeleted,
          created_at: cat.createdAt,
          updated_at: cat.updatedAt,
        },
        { onConflict: 'id' }
      );
    } catch {
      // Keep local fallback resilient
    }
  }

  private async persistPlanToSupabase(plan: StudyPlanRecord): Promise<void> {
    const supabase = this.getSupabase();
    if (!supabase) return;
    try {
      await supabase.from('plans').upsert(
        {
          id: plan.id,
          slug: plan.slug,
          title: plan.title,
          subtitle: plan.subtitle,
          description: plan.description,
          category_ids: plan.categoryIds,
          sub_category_ids: plan.subCategoryIds,
          duration_days: plan.durationDays,
          cover_image_url: plan.coverImageUrl ?? null,
          intro_video_url: plan.introVideoUrl ?? null,
          has_video: plan.hasVideo,
          has_audio: plan.hasAudio,
          author_name: plan.authorName,
          author_role: plan.authorRole,
          author_bio: plan.authorBio,
          featured_rank: plan.featuredRank,
          completion_count: plan.completionCount,
          status: plan.status,
          review_notes: plan.reviewNotes,
          reviewed_by_email: plan.reviewedByEmail,
          created_by_uid: plan.createdByUid,
          created_by_email: plan.createdByEmail,
          version_number: plan.versionNumber,
          is_deleted: plan.isDeleted,
          created_at: plan.createdAt,
          updated_at: plan.updatedAt,
        },
        { onConflict: 'id' }
      );

      await supabase
        .from('plan_day_items')
        .update({ is_deleted: true, updated_at: plan.updatedAt })
        .eq('plan_id', plan.id);
      await supabase
        .from('plan_days')
        .update({ is_deleted: true, updated_at: plan.updatedAt })
        .eq('plan_id', plan.id);

      if (plan.days.length > 0) {
        await supabase.from('plan_days').upsert(
          plan.days.map((d) => ({
            id: d.id,
            plan_id: plan.id,
            day_number: d.dayNumber,
            title: d.title,
            subtitle: d.subtitle,
            commentary_text: d.commentaryText,
            explanation_video_url: d.explanationVideoUrl ?? null,
            video_duration_sec: d.videoDurationSec,
            audio_url: d.audioUrl ?? null,
            author_note: d.authorNote,
            estimated_minutes: d.estimatedMinutes,
            version_number: d.versionNumber,
            is_deleted: d.isDeleted,
            created_at: d.createdAt,
            updated_at: d.updatedAt,
          })),
          { onConflict: 'id' }
        );

        const allItems = plan.days.flatMap((d) =>
          d.items.map((it) => ({
            id: it.id,
            plan_day_id: d.id,
            plan_id: plan.id,
            item_order: it.itemOrder,
            item_type: it.itemType,
            title: it.title,
            subtitle: it.subtitle,
            book_id: it.bookId,
            chapter_id: it.chapterId,
            clause_id: it.clauseId,
            article_ref: it.articleRef,
            case_name: it.caseName,
            legal_sections: it.legalSections,
            previous_context: it.previousContext,
            legal_issues: it.legalIssues,
            resolution: it.resolution,
            reading_text: it.readingText,
            video_url: it.videoUrl ?? null,
            audio_url: it.audioUrl ?? null,
            duration_minutes: it.durationMinutes,
            is_deleted: it.isDeleted,
            created_at: it.createdAt,
            updated_at: it.updatedAt,
          }))
        );
        if (allItems.length > 0) {
          await supabase.from('plan_day_items').upsert(allItems, { onConflict: 'id' });
        }
      }
    } catch {
      // Keep local fallback resilient
    }
  }

  async getBootstrap(includeDrafts = false): Promise<PlansBootstrapPayload> {
    const db = await this.loadDb();
    const categories = db.categories
      .filter((c) => !c.isDeleted && (includeDrafts || c.isActive))
      .sort((a, b) => a.displayOrder - b.displayOrder);
    const plans = db.plans
      .filter((p) => !p.isDeleted && (includeDrafts || p.status === 'published'))
      .sort((a, b) => a.featuredRank - b.featuredRank || b.updatedAt.localeCompare(a.updatedAt));
    return { categories, plans };
  }

  async listCategories(includeInactive = true): Promise<PlanCategoryRecord[]> {
    const db = await this.loadDb();
    return db.categories
      .filter((c) => !c.isDeleted && (includeInactive || c.isActive))
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }

  async upsertCategory(input: Partial<PlanCategoryRecord> & { name: string }): Promise<PlanCategoryRecord> {
    const db = await this.loadDb();
    const nowIso = new Date().toISOString();
    const name = String(input.name ?? '').trim();
    if (!name) throw new Error('Category name is required.');

    const id = sanitizePlanSlugOrId(input.id || `cat-${name}`, 'cat');
    const existing = db.categories.find((c) => c.id === id);
    const parentId =
      typeof input.parentId === 'string' && input.parentId.trim() && input.parentId !== id
        ? input.parentId.trim()
        : null;

    if (parentId && !db.categories.some((c) => c.id === parentId && !c.isDeleted)) {
      throw new Error(`Parent category ${parentId} not found.`);
    }

    const record: PlanCategoryRecord = {
      id,
      parentId,
      name,
      slug: sanitizePlanSlugOrId(input.slug || name, 'category'),
      description: String(input.description ?? existing?.description ?? '').trim(),
      colorToken: normalizeColorToken(input.colorToken ?? existing?.colorToken),
      iconName: String(input.iconName ?? existing?.iconName ?? 'book').trim() || 'book',
      coverImageUrl:
        typeof input.coverImageUrl === 'string'
          ? input.coverImageUrl.trim() || undefined
          : existing?.coverImageUrl,
      displayOrder:
        typeof input.displayOrder === 'number' && input.displayOrder > 0
          ? Math.round(input.displayOrder)
          : existing?.displayOrder ??
            db.categories.filter((c) => !c.isDeleted && c.parentId === parentId).length + 1,
      isActive: typeof input.isActive === 'boolean' ? input.isActive : existing?.isActive ?? true,
      versionNumber: (existing?.versionNumber ?? 0) + 1,
      isDeleted: false,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    const idx = db.categories.findIndex((c) => c.id === id);
    if (idx >= 0) {
      db.categories[idx] = record;
    } else {
      db.categories.push(record);
    }

    await this.saveDb();
    await this.persistCategoryToSupabase(record);
    return record;
  }

  async reorderCategories(orderedIds: string[]): Promise<PlanCategoryRecord[]> {
    const db = await this.loadDb();
    const nowIso = new Date().toISOString();
    for (let i = 0; i < orderedIds.length; i += 1) {
      const cat = db.categories.find((c) => c.id === orderedIds[i] && !c.isDeleted);
      if (cat) {
        cat.displayOrder = i + 1;
        cat.versionNumber += 1;
        cat.updatedAt = nowIso;
        await this.persistCategoryToSupabase(cat);
      }
    }
    await this.saveDb();
    return this.listCategories(true);
  }

  async deleteCategory(categoryId: string): Promise<{ deletedId: string }> {
    const db = await this.loadDb();
    const nowIso = new Date().toISOString();
    const target = db.categories.find((c) => c.id === categoryId && !c.isDeleted);
    if (!target) throw new Error(`Category ${categoryId} not found.`);

    target.isDeleted = true;
    target.isActive = false;
    target.versionNumber += 1;
    target.updatedAt = nowIso;
    await this.persistCategoryToSupabase(target);

    for (const child of db.categories) {
      if (child.parentId === categoryId && !child.isDeleted) {
        child.isDeleted = true;
        child.isActive = false;
        child.versionNumber += 1;
        child.updatedAt = nowIso;
        await this.persistCategoryToSupabase(child);
      }
    }

    await this.saveDb();
    return { deletedId: categoryId };
  }

  async listPlans(includeDrafts = true): Promise<StudyPlanRecord[]> {
    const db = await this.loadDb();
    return db.plans
      .filter((p) => !p.isDeleted && (includeDrafts || p.status === 'published'))
      .sort((a, b) => a.featuredRank - b.featuredRank || b.updatedAt.localeCompare(a.updatedAt));
  }

  async getPlanById(planId: string): Promise<StudyPlanRecord | null> {
    const db = await this.loadDb();
    return db.plans.find((p) => p.id === planId && !p.isDeleted) ?? null;
  }

  async upsertPlan(input: Partial<StudyPlanRecord> & { title: string }): Promise<StudyPlanRecord> {
    const db = await this.loadDb();
    const nowIso = new Date().toISOString();
    const title = String(input.title ?? '').trim();
    if (!title) throw new Error('Plan title is required.');

    const id = sanitizePlanSlugOrId(input.id || `plan-${title}`, 'plan');
    const existing = db.plans.find((p) => p.id === id);

    const days: PlanDayRecord[] = Array.isArray(input.days)
      ? input.days
          .filter((d) => !d.isDeleted)
          .map((d, idx) => normalizeDay(d, id, idx, nowIso))
          .sort((a, b) => a.dayNumber - b.dayNumber)
      : existing?.days ?? [];

    const hasVideo =
      Boolean(input.introVideoUrl?.trim()) ||
      days.some(
        (d) =>
          Boolean(d.explanationVideoUrl) ||
          d.items.some((it) => Boolean(it.videoUrl) || it.itemType === 'video_commentary')
      );
    const hasAudio =
      Boolean(input.hasAudio) ||
      days.some((d) => Boolean(d.audioUrl) || d.items.some((it) => Boolean(it.audioUrl)));

    const durationDays =
      typeof input.durationDays === 'number' && input.durationDays > 0
        ? Math.round(input.durationDays)
        : Math.max(1, days.length || existing?.durationDays || 1);

    const record: StudyPlanRecord = {
      id,
      slug: sanitizePlanSlugOrId(input.slug || title, 'plan'),
      title,
      subtitle: String(input.subtitle ?? existing?.subtitle ?? '').trim(),
      description: String(input.description ?? existing?.description ?? '').trim(),
      categoryIds: Array.isArray(input.categoryIds)
        ? Array.from(new Set(input.categoryIds.map((c) => String(c).trim()).filter(Boolean)))
        : existing?.categoryIds ?? [],
      subCategoryIds: Array.isArray(input.subCategoryIds)
        ? Array.from(new Set(input.subCategoryIds.map((c) => String(c).trim()).filter(Boolean)))
        : existing?.subCategoryIds ?? [],
      durationDays,
      coverImageUrl:
        typeof input.coverImageUrl === 'string'
          ? input.coverImageUrl.trim() || undefined
          : existing?.coverImageUrl,
      introVideoUrl:
        typeof input.introVideoUrl === 'string'
          ? input.introVideoUrl.trim() || undefined
          : existing?.introVideoUrl,
      hasVideo,
      hasAudio,
      authorName: String(input.authorName ?? existing?.authorName ?? 'Editorial Legal Bench').trim(),
      authorRole: String(input.authorRole ?? existing?.authorRole ?? 'Constitutional Law Educator').trim(),
      authorBio: String(input.authorBio ?? existing?.authorBio ?? '').trim(),
      featuredRank:
        typeof input.featuredRank === 'number'
          ? Math.round(input.featuredRank)
          : existing?.featuredRank ?? db.plans.length + 1,
      completionCount:
        typeof input.completionCount === 'number'
          ? Math.max(0, Math.round(input.completionCount))
          : existing?.completionCount ?? 0,
      status: normalizePlanStatus(input.status ?? existing?.status),
      reviewNotes: String(input.reviewNotes ?? existing?.reviewNotes ?? '').trim(),
      reviewedByEmail: String(input.reviewedByEmail ?? existing?.reviewedByEmail ?? '').trim(),
      createdByUid: String(input.createdByUid ?? existing?.createdByUid ?? 'cms-admin').trim(),
      createdByEmail: String(input.createdByEmail ?? existing?.createdByEmail ?? '').trim(),
      versionNumber: (existing?.versionNumber ?? 0) + 1,
      isDeleted: false,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      days,
    };

    const idx = db.plans.findIndex((p) => p.id === id);
    if (idx >= 0) {
      db.plans[idx] = record;
    } else {
      db.plans.unshift(record);
    }

    await this.saveDb();
    await this.persistPlanToSupabase(record);
    return record;
  }

  async reviewPlan(
    planId: string,
    params: { status: PlanStatus; reviewNotes?: string; reviewedByEmail?: string }
  ): Promise<StudyPlanRecord> {
    const db = await this.loadDb();
    const existing = db.plans.find((p) => p.id === planId && !p.isDeleted);
    if (!existing) throw new Error(`Plan ${planId} not found.`);
    const nowIso = new Date().toISOString();
    const updated: StudyPlanRecord = {
      ...existing,
      status: normalizePlanStatus(params.status),
      reviewNotes:
        typeof params.reviewNotes === 'string' ? params.reviewNotes.trim() : existing.reviewNotes,
      reviewedByEmail:
        typeof params.reviewedByEmail === 'string' && params.reviewedByEmail.trim()
          ? params.reviewedByEmail.trim()
          : existing.reviewedByEmail,
      versionNumber: existing.versionNumber + 1,
      updatedAt: nowIso,
    };
    const idx = db.plans.findIndex((p) => p.id === planId);
    db.plans[idx] = updated;
    await this.saveDb();
    await this.persistPlanToSupabase(updated);
    return updated;
  }

  async deletePlan(planId: string): Promise<{ deletedId: string }> {
    const db = await this.loadDb();
    const existing = db.plans.find((p) => p.id === planId && !p.isDeleted);
    if (!existing) throw new Error(`Plan ${planId} not found.`);
    const nowIso = new Date().toISOString();
    existing.isDeleted = true;
    existing.versionNumber += 1;
    existing.updatedAt = nowIso;
    await this.saveDb();
    await this.persistPlanToSupabase(existing);
    return { deletedId: planId };
  }

  async getUserPlanState(userId: string): Promise<{
    subscriptions: UserPlanSubscriptionRecord[];
    progress: UserPlanProgressRecord[];
  }> {
    const cleanUserId = sanitizePlanSlugOrId(userId, 'guest');
    const db = await this.loadDb();
    const supabase = this.getSupabase();

    if (supabase) {
      try {
        const [subsRes, progRes] = await Promise.all([
          supabase.from('user_plan_subscriptions').select('*').eq('user_id', cleanUserId),
          supabase.from('user_plan_progress').select('*').eq('user_id', cleanUserId),
        ]);
        if (!subsRes.error && Array.isArray(subsRes.data)) {
          const remoteSubs: UserPlanSubscriptionRecord[] = subsRes.data.map((r) => ({
            id: String(r.id),
            userId: String(r.user_id),
            planId: String(r.plan_id),
            studyMode: r.study_mode === 'group' ? 'group' : 'solo',
            visibleToFriends: Boolean(r.visible_to_friends),
            isSaved: Boolean(r.is_saved),
            status: r.status === 'completed' ? 'completed' : 'active',
            startedAt: String(r.started_at ?? new Date().toISOString()),
            completedAt: typeof r.completed_at === 'string' ? r.completed_at : undefined,
            rating: typeof r.rating === 'number' ? r.rating : undefined,
            reviewText: String(r.review_text ?? ''),
            updatedAt: String(r.updated_at ?? new Date().toISOString()),
          }));
          const remoteProg: UserPlanProgressRecord[] = Array.isArray(progRes.data)
            ? progRes.data.map((r) => ({
                id: String(r.id),
                userId: String(r.user_id),
                planId: String(r.plan_id),
                planDayId: String(r.plan_day_id),
                planDayItemId: String(r.plan_day_item_id),
                isCompleted: Boolean(r.is_completed),
                completedAt: String(r.completed_at ?? new Date().toISOString()),
              }))
            : [];
          return { subscriptions: remoteSubs, progress: remoteProg };
        }
      } catch {
        // fallback to local cache
      }
    }

    return {
      subscriptions: db.subscriptions.filter((s) => s.userId === cleanUserId),
      progress: db.progress.filter((p) => p.userId === cleanUserId),
    };
  }

  async upsertSubscription(params: {
    userId: string;
    planId: string;
    studyMode?: PlanStudyMode;
    visibleToFriends?: boolean;
    isSaved?: boolean;
    status?: 'active' | 'completed';
    rating?: number;
    reviewText?: string;
  }): Promise<UserPlanSubscriptionRecord> {
    const db = await this.loadDb();
    const cleanUserId = sanitizePlanSlugOrId(params.userId, 'guest');
    const cleanPlanId = sanitizePlanSlugOrId(params.planId, 'plan');
    const nowIso = new Date().toISOString();

    const idx = db.subscriptions.findIndex(
      (s) => s.userId === cleanUserId && s.planId === cleanPlanId
    );
    const existing = idx >= 0 ? db.subscriptions[idx] : undefined;

    const nextStatus = params.status ?? existing?.status ?? 'active';
    const record: UserPlanSubscriptionRecord = {
      id: existing?.id ?? `sub_${cleanUserId}_${cleanPlanId}`,
      userId: cleanUserId,
      planId: cleanPlanId,
      studyMode: params.studyMode ?? existing?.studyMode ?? 'solo',
      visibleToFriends:
        typeof params.visibleToFriends === 'boolean'
          ? params.visibleToFriends
          : existing?.visibleToFriends ?? false,
      isSaved: typeof params.isSaved === 'boolean' ? params.isSaved : existing?.isSaved ?? false,
      status: nextStatus,
      startedAt: existing?.startedAt ?? nowIso,
      completedAt:
        nextStatus === 'completed'
          ? existing?.completedAt ?? nowIso
          : existing?.completedAt,
      rating:
        typeof params.rating === 'number' && params.rating >= 1 && params.rating <= 5
          ? Math.round(params.rating)
          : existing?.rating,
      reviewText:
        typeof params.reviewText === 'string' ? params.reviewText : existing?.reviewText ?? '',
      updatedAt: nowIso,
    };

    if (idx >= 0) {
      db.subscriptions[idx] = record;
    } else {
      db.subscriptions.push(record);
    }

    if (nextStatus === 'completed' && existing?.status !== 'completed') {
      const plan = db.plans.find((p) => p.id === cleanPlanId);
      if (plan) {
        plan.completionCount += 1;
        await this.persistPlanToSupabase(plan);
      }
    }

    await this.saveDb();

    const supabase = this.getSupabase();
    if (supabase) {
      try {
        await supabase.from('user_plan_subscriptions').upsert(
          {
            id: record.id,
            user_id: record.userId,
            plan_id: record.planId,
            study_mode: record.studyMode,
            visible_to_friends: record.visibleToFriends,
            is_saved: record.isSaved,
            status: record.status,
            started_at: record.startedAt,
            completed_at: record.completedAt ?? null,
            rating: record.rating ?? null,
            review_text: record.reviewText,
            updated_at: record.updatedAt,
          },
          { onConflict: 'user_id,plan_id' }
        );
      } catch {
        // resilient fallback
      }
    }

    return record;
  }

  async setPlanItemProgress(params: {
    userId: string;
    planId: string;
    planDayId: string;
    planDayItemId: string;
    isCompleted: boolean;
  }): Promise<UserPlanProgressRecord> {
    const db = await this.loadDb();
    const cleanUserId = sanitizePlanSlugOrId(params.userId, 'guest');
    const cleanPlanId = sanitizePlanSlugOrId(params.planId, 'plan');
    const cleanDayId = sanitizePlanSlugOrId(params.planDayId, 'day');
    const cleanItemId = sanitizePlanSlugOrId(params.planDayItemId, 'item');
    const nowIso = new Date().toISOString();

    const idx = db.progress.findIndex(
      (p) =>
        p.userId === cleanUserId &&
        p.planDayId === cleanDayId &&
        p.planDayItemId === cleanItemId
    );
    const record: UserPlanProgressRecord = {
      id: idx >= 0 ? db.progress[idx].id : `prog_${cleanUserId}_${cleanDayId}_${cleanItemId}`,
      userId: cleanUserId,
      planId: cleanPlanId,
      planDayId: cleanDayId,
      planDayItemId: cleanItemId,
      isCompleted: Boolean(params.isCompleted),
      completedAt: nowIso,
    };

    if (idx >= 0) {
      db.progress[idx] = record;
    } else {
      db.progress.push(record);
    }

    await this.saveDb();

    const supabase = this.getSupabase();
    if (supabase) {
      try {
        await supabase.from('user_plan_progress').upsert(
          {
            id: record.id,
            user_id: record.userId,
            plan_id: record.planId,
            plan_day_id: record.planDayId,
            plan_day_item_id: record.planDayItemId,
            is_completed: record.isCompleted,
            completed_at: record.completedAt,
          },
          { onConflict: 'user_id,plan_day_id,plan_day_item_id' }
        );
      } catch {
        // resilient fallback
      }
    }

    return record;
  }

  async saveUploadedMedia(params: {
    planId?: string;
    originalFilename: string;
    mimeType: string;
    base64Data: string;
  }): Promise<{
    assetId: string;
    mediaUrl: string;
    publicUrl: string;
    mimeType: string;
    byteSize: number;
  }> {
    const cleanMime = params.mimeType.split(';')[0].trim().toLowerCase();
    const ext = ALLOWED_PLAN_MEDIA_MIME_TYPES[cleanMime];
    if (!ext) {
      throw new Error(
        `Unsupported media type "${params.mimeType}". Upload MP4, WebM, MOV, JPG, PNG, WebP, MP3, WAV, or M4A.`
      );
    }

    const rawBase64 = params.base64Data.includes(',')
      ? params.base64Data.split(',').pop() ?? ''
      : params.base64Data;
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.byteLength === 0) {
      throw new Error('Uploaded file is empty.');
    }

    const maxBytes = cleanMime.startsWith('video/') ? MAX_PLAN_VIDEO_BYTES : MAX_PLAN_IMAGE_BYTES;
    if (buffer.byteLength > maxBytes) {
      throw new Error(
        `File exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB.`
      );
    }

    const assetId = `plan-media-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const safeFileName = `${assetId}${ext}`;
    const resolvedDir = path.resolve(this.mediaDir);
    const localFilePath = path.resolve(resolvedDir, safeFileName);
    if (!localFilePath.startsWith(resolvedDir + path.sep)) {
      throw new Error('Invalid local media file path.');
    }

    await fs.mkdir(resolvedDir, { recursive: true });
    await fs.writeFile(localFilePath, buffer);

    const s3Key = [
      'plans',
      sanitizeS3Segment(params.planId || 'shared'),
      safeFileName,
    ].join('/');

    let publicUrl = `/api/plans/media/${safeFileName}`;
    if (!this.forceLocalFallback && isSupabaseS3Configured()) {
      const s3Res = await uploadAudioToSupabaseS3({
        key: s3Key,
        body: buffer,
        contentType: cleanMime,
      });
      if (s3Res?.publicUrl) {
        publicUrl = s3Res.publicUrl;
      }
    }

    const db = await this.loadDb();
    db.mediaAssets[safeFileName] = {
      assetId: safeFileName,
      fileName: safeFileName,
      mimeType: cleanMime,
      byteSize: buffer.byteLength,
      s3Key,
      publicUrl,
      createdAt: new Date().toISOString(),
    };
    await this.saveDb();

    return {
      assetId: safeFileName,
      mediaUrl: `/api/plans/media/${safeFileName}`,
      publicUrl,
      mimeType: cleanMime,
      byteSize: buffer.byteLength,
    };
  }

  async readMediaAsset(assetId: string): Promise<{
    buffer: Buffer;
    mimeType: string;
    fileName: string;
  } | null> {
    const safeId = path.basename(assetId).replace(/[^a-zA-Z0-9._-]+/g, '');
    if (!safeId) return null;

    const resolvedDir = path.resolve(this.mediaDir);
    const localFilePath = path.resolve(resolvedDir, safeId);
    if (!localFilePath.startsWith(resolvedDir + path.sep)) {
      return null;
    }

    const ext = path.extname(safeId).toLowerCase();
    const mimeEntry = Object.entries(ALLOWED_PLAN_MEDIA_MIME_TYPES).find(([, v]) => v === ext);
    const mimeType = mimeEntry?.[0] ?? 'application/octet-stream';

    try {
      const buffer = await fs.readFile(localFilePath);
      return { buffer, mimeType, fileName: safeId };
    } catch {
      const db = await this.loadDb();
      const entry = db.mediaAssets[safeId];
      if (entry?.s3Key && !this.forceLocalFallback) {
        const s3Obj = await downloadAudioFromSupabaseS3(entry.s3Key).catch(() => null);
        if (s3Obj?.buffer) {
          await fs.mkdir(resolvedDir, { recursive: true });
          await fs.writeFile(localFilePath, s3Obj.buffer);
          return {
            buffer: s3Obj.buffer,
            mimeType: entry.mimeType || s3Obj.contentType || mimeType,
            fileName: safeId,
          };
        }
      }
      return null;
    }
  }
}

export const plansStore = new PlansStore();
