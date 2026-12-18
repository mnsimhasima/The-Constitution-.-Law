import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CmsNotificationRecord,
  CmsNotificationType,
  DailySpotlightRecord,
  DailySpotlightStatus,
  SpotlightFrameRecord,
  SpotlightFrameType,
} from '../types/backend.ts';
import {
  createSeededSampleSpotlight,
  formatLocalDateIso,
} from '../data/spotlightSeedData.ts';
import { getSupabaseAdmin } from './supabaseClient.ts';
import {
  downloadAudioFromSupabaseS3,
  isSupabaseS3Configured,
  sanitizeS3Segment,
  uploadAudioToSupabaseS3,
} from './supabaseS3.ts';

export { createSeededSampleSpotlight, formatLocalDateIso };

export const ALLOWED_SPOTLIGHT_MEDIA_MIME_TYPES: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/ogg': '.ogg',
  'audio/webm': '.webm',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export const MAX_SPOTLIGHT_VIDEO_BYTES = 45 * 1024 * 1024;
export const MAX_SPOTLIGHT_AUDIO_BYTES = 20 * 1024 * 1024;
export const MAX_SPOTLIGHT_IMAGE_BYTES = 8 * 1024 * 1024;

interface SpotlightMediaIndexEntry {
  assetId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  s3Key?: string;
  publicUrl: string;
  createdAt: string;
}

interface SpotlightFallbackDatabase {
  spotlights: DailySpotlightRecord[];
  notifications: CmsNotificationRecord[];
  mediaAssets: Record<string, SpotlightMediaIndexEntry>;
}



export function sanitizeSpotlightId(value: string, fallback = 'spotlight'): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  return cleaned || `${fallback}-${crypto.randomBytes(4).toString('hex')}`;
}

export function synthesizeSampleAudioWav(seedKey: string, durationSec = 2.4): Buffer {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const clamped = Math.min(5, Math.max(1.2, durationSec));
  const numSamples = Math.floor(sampleRate * clamped);
  const dataByteLength = numSamples * numChannels * 2;
  const buffer = Buffer.alloc(44 + dataByteLength);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * 2, 28);
  buffer.writeUInt16LE(numChannels * 2, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataByteLength, 40);

  const hash = crypto.createHash('sha256').update(seedKey).digest();
  const notes = [261.63, 293.66, 329.63, 392.0, 440.0];
  const f1 = notes[hash[0] % notes.length];
  const f2 = f1 * 1.25;
  const f3 = f1 * 1.5;

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.08);
    const release = Math.min(1, (clamped - t) / 0.35);
    const env = Math.max(0, Math.min(attack, release)) * 0.22;
    const wave =
      0.55 * Math.sin(2 * Math.PI * f1 * t) +
      0.28 * Math.sin(2 * Math.PI * f2 * t) +
      0.17 * Math.sin(2 * Math.PI * f3 * t);
    const sample = Math.max(-1, Math.min(1, wave * env));
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  return buffer;
}



function normalizeFrame(
  raw: Partial<SpotlightFrameRecord>,
  spotlightId: string,
  index: number,
  nowIso: string
): SpotlightFrameRecord {
  const validTypes: SpotlightFrameType[] = [
    'overview',
    'video',
    'long_definition',
    'actual_article',
    'current_situation',
    'custom',
  ];
  const frameType = validTypes.includes(raw.frameType as SpotlightFrameType)
    ? (raw.frameType as SpotlightFrameType)
    : 'custom';
  return {
    id: sanitizeSpotlightId(raw.id || `${spotlightId}-frame-${index + 1}`, 'frame'),
    spotlightId,
    frameOrder: typeof raw.frameOrder === 'number' && raw.frameOrder > 0 ? raw.frameOrder : index + 1,
    frameType,
    kicker: String(raw.kicker ?? '').trim(),
    title: String(raw.title ?? `Spotlight Frame ${index + 1}`).trim() || `Spotlight Frame ${index + 1}`,
    bodyText: String(raw.bodyText ?? ''),
    actionDoNow: String(raw.actionDoNow ?? ''),
    actionCanDo: String(raw.actionCanDo ?? ''),
    actionWillDo: String(raw.actionWillDo ?? ''),
    currentContext: String(raw.currentContext ?? ''),
    mediaUrl: typeof raw.mediaUrl === 'string' && raw.mediaUrl.trim() ? raw.mediaUrl.trim() : '',
    mediaMimeType:
      typeof raw.mediaMimeType === 'string' && raw.mediaMimeType.trim()
        ? raw.mediaMimeType.trim()
        : '',
    audioUrl: typeof raw.audioUrl === 'string' && raw.audioUrl.trim() ? raw.audioUrl.trim() : '',
    durationSec: typeof raw.durationSec === 'number' && raw.durationSec >= 0 ? raw.durationSec : 0,
    versionNumber: typeof raw.versionNumber === 'number' && raw.versionNumber > 0 ? raw.versionNumber : 1,
    isDeleted: Boolean(raw.isDeleted),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso,
    updatedAt: nowIso,
  };
}

export class SpotlightStore {
  private readonly fallbackFilePath: string;
  private readonly mediaDir: string;
  private readonly forceLocalFallback: boolean;
  private dbCache: SpotlightFallbackDatabase | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(options?: {
    fallbackFilePath?: string;
    mediaDir?: string;
    forceLocalFallback?: boolean;
  }) {
    this.fallbackFilePath =
      options?.fallbackFilePath ?? path.resolve(process.cwd(), 'data', 'spotlights-fallback.json');
    this.mediaDir =
      options?.mediaDir ?? path.resolve(process.cwd(), 'data', 'spotlight-media');
    this.forceLocalFallback = Boolean(options?.forceLocalFallback);
  }

  private getSupabase() {
    if (this.forceLocalFallback) return null;
    return getSupabaseAdmin();
  }

  private async loadDb(): Promise<SpotlightFallbackDatabase> {
    if (this.dbCache) return this.dbCache;

    const todayIso = formatLocalDateIso();
    try {
      const raw = await fs.readFile(this.fallbackFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<SpotlightFallbackDatabase>;
      const spotlights =
        Array.isArray(parsed.spotlights) && parsed.spotlights.length > 0
          ? parsed.spotlights
          : [createSeededSampleSpotlight(todayIso)];
      const notifications = Array.isArray(parsed.notifications) ? parsed.notifications : [];
      const mediaAssets = parsed.mediaAssets ?? {};
      this.dbCache = { spotlights, notifications, mediaAssets };
    } catch {
      this.dbCache = {
        spotlights: [createSeededSampleSpotlight(todayIso)],
        notifications: [],
        mediaAssets: {},
      };
      await this.saveDb();
    }

    // Attempt Supabase sync hydration when tables exist
    const supabase = this.getSupabase();
    if (supabase) {
      try {
        const [spotsRes, framesRes, notifRes] = await Promise.all([
          supabase
            .from('daily_spotlights')
            .select('*')
            .eq('is_deleted', false)
            .order('spotlight_date', { ascending: false }),
          supabase
            .from('spotlight_frames')
            .select('*')
            .eq('is_deleted', false)
            .order('frame_order', { ascending: true }),
          supabase
            .from('cms_notifications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(80),
        ]);

        if (!spotsRes.error && Array.isArray(spotsRes.data) && spotsRes.data.length > 0) {
          const framesBySpot = new Map<string, SpotlightFrameRecord[]>();
          for (const fr of framesRes.data ?? []) {
            const list = framesBySpot.get(fr.spotlight_id) ?? [];
            list.push({
              id: fr.id,
              spotlightId: fr.spotlight_id,
              frameOrder: Number(fr.frame_order ?? 1),
              frameType: fr.frame_type as SpotlightFrameType,
              kicker: fr.kicker ?? '',
              title: fr.title ?? '',
              bodyText: fr.body_text ?? '',
              actionDoNow: fr.action_do_now ?? '',
              actionCanDo: fr.action_can_do ?? '',
              actionWillDo: fr.action_will_do ?? '',
              currentContext: fr.current_context ?? '',
              mediaUrl: fr.media_url ?? '',
              mediaMimeType: fr.media_mime_type ?? '',
              audioUrl: fr.audio_url ?? '',
              durationSec: Number(fr.duration_sec ?? 0),
              versionNumber: Number(fr.version_number ?? 1),
              isDeleted: Boolean(fr.is_deleted),
              createdAt: fr.created_at,
              updatedAt: fr.updated_at,
            });
            framesBySpot.set(fr.spotlight_id, list);
          }

          this.dbCache.spotlights = spotsRes.data.map((row) => ({
            id: row.id,
            spotlightDate: String(row.spotlight_date).slice(0, 10),
            title: row.title,
            subtitle: row.subtitle ?? '',
            articleNumber: row.article_number ?? '',
            bookId: row.book_id ?? 'constitution-india',
            chapterId: row.chapter_id ?? 'ind-preamble-rights',
            clauseId: row.clause_id ?? 'ind-art-21',
            coverImageUrl: row.cover_image_url ?? undefined,
            status: row.status as DailySpotlightStatus,
            autoRenderDaily: Boolean(row.auto_render_daily),
            notifyTimeMidnight: Boolean(row.notify_time_midnight),
            notifyTimeMorning: Boolean(row.notify_time_morning),
            versionNumber: Number(row.version_number ?? 1),
            isDeleted: Boolean(row.is_deleted),
            createdByEmail: row.created_by_email ?? '',
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            frames: (framesBySpot.get(row.id) ?? []).sort((a, b) => a.frameOrder - b.frameOrder),
          }));
        } else if (!spotsRes.error && Array.isArray(spotsRes.data) && spotsRes.data.length === 0) {
          // Seed initial spotlight into Supabase PostgreSQL when table exists and is empty
          for (const seed of this.dbCache.spotlights) {
            await this.persistSpotlightToSupabase(seed);
          }
        }

        if (!notifRes.error && Array.isArray(notifRes.data) && notifRes.data.length > 0) {
          this.dbCache.notifications = notifRes.data.map((row) => ({
            id: row.id,
            notificationType: row.notification_type as CmsNotificationType,
            title: row.title,
            message: row.message,
            scheduledSlot: row.scheduled_slot ?? '00:00',
            triggerDate: String(row.trigger_date).slice(0, 10),
            targetSection: (row.target_section || 'daily-spotlight') as 'daily-spotlight',
            spotlightId: row.spotlight_id ?? '',
            isRead: Boolean(row.is_read),
            createdAt: row.created_at,
          }));
        }
      } catch {
        // Keep local fallback when Supabase tables have not been migrated yet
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

  private async persistSpotlightToSupabase(record: DailySpotlightRecord): Promise<void> {
    const supabase = this.getSupabase();
    if (!supabase) return;
    try {
      await supabase.from('daily_spotlights').upsert(
        {
          id: record.id,
          spotlight_date: record.spotlightDate,
          title: record.title,
          subtitle: record.subtitle,
          article_number: record.articleNumber,
          book_id: record.bookId,
          chapter_id: record.chapterId,
          clause_id: record.clauseId,
          cover_image_url: record.coverImageUrl ?? null,
          status: record.status,
          auto_render_daily: record.autoRenderDaily,
          notify_time_midnight: record.notifyTimeMidnight,
          notify_time_morning: record.notifyTimeMorning,
          version_number: record.versionNumber,
          is_deleted: record.isDeleted,
          created_by_email: record.createdByEmail,
          created_at: record.createdAt,
          updated_at: record.updatedAt,
        },
        { onConflict: 'id' }
      );

      // Soft-delete frames no longer in active list, then upsert current frames
      await supabase
        .from('spotlight_frames')
        .update({ is_deleted: true, updated_at: record.updatedAt })
        .eq('spotlight_id', record.id);

      if (record.frames.length > 0) {
        await supabase.from('spotlight_frames').upsert(
          record.frames.map((frame, index) => ({
            id: frame.id,
            spotlight_id: record.id,
            frame_order: index + 1,
            frame_type: frame.frameType,
            kicker: frame.kicker,
            title: frame.title,
            body_text: frame.bodyText,
            action_do_now: frame.actionDoNow,
            action_can_do: frame.actionCanDo,
            action_will_do: frame.actionWillDo,
            current_context: frame.currentContext,
            media_url: frame.mediaUrl || null,
            media_mime_type: frame.mediaMimeType || '',
            audio_url: frame.audioUrl || null,
            duration_sec: frame.durationSec || 0,
            version_number: frame.versionNumber ?? 1,
            is_deleted: Boolean(frame.isDeleted),
            created_at: frame.createdAt,
            updated_at: frame.updatedAt,
          })),
          { onConflict: 'id' }
        );
      }
    } catch {
      // Resilient if Supabase tables have not yet been executed in SQL editor
    }
  }

  private async persistNotificationToSupabase(notif: CmsNotificationRecord): Promise<void> {
    const supabase = this.getSupabase();
    if (!supabase) return;
    try {
      await supabase.from('cms_notifications').upsert(
        {
          id: notif.id,
          notification_type: notif.notificationType,
          title: notif.title,
          message: notif.message,
          scheduled_slot: notif.scheduledSlot,
          trigger_date: notif.triggerDate,
          target_section: notif.targetSection,
          spotlight_id: notif.spotlightId,
          is_read: notif.isRead,
          created_at: notif.createdAt,
        },
        { onConflict: 'id' }
      );
    } catch {
      // Ignore when Supabase table is not yet created
    }
  }

  /**
   * Evaluates daily auto-render status and generates deterministic 12:00 AM midnight
   * and 06:00 AM CMS reminder notifications for today's date if not already present.
   */
  async ensureDailyScheduleEvaluated(now: Date = new Date()): Promise<{
    todayIso: string;
    activeSpotlight: DailySpotlightRecord | null;
    createdNotifications: CmsNotificationRecord[];
  }> {
    const db = await this.loadDb();
    const todayIso = formatLocalDateIso(now);
    const activeSpotlights = db.spotlights.filter((s) => !s.isDeleted);

    const exactTodayPublished = activeSpotlights.find(
      (s) => s.spotlightDate === todayIso && s.status === 'published'
    );
    const autoRenderFallback = activeSpotlights.find(
      (s) => s.autoRenderDaily && s.status === 'published'
    );
    const latestPublished = activeSpotlights.find((s) => s.status === 'published');

    const selected = exactTodayPublished ?? autoRenderFallback ?? latestPublished ?? null;
    const hasCustomForToday = activeSpotlights.some(
      (s) => s.spotlightDate === todayIso && s.id !== 'spotlight-article-21-sample'
    );

    const created: CmsNotificationRecord[] = [];
    const hour = now.getHours();

    const shouldEnableMidnight = selected ? selected.notifyTimeMidnight : true;
    const shouldEnableMorning = selected ? selected.notifyTimeMorning : true;

    const midnightId = `notif-midnight-${todayIso}`;
    if (
      shouldEnableMidnight &&
      hour >= 0 &&
      !db.notifications.some((n) => n.id === midnightId)
    ) {
      const midnightNotif: CmsNotificationRecord = {
        id: midnightId,
        notificationType: 'spotlight_midnight',
        title: '12:00 AM Midnight Spotlight Reminder',
        message: hasCustomForToday
          ? `Today's Spotlight (${todayIso}) is active and auto-rendered in the mobile Studio screen.`
          : `New day (${todayIso}): Review or create Today's Constitution Spotlight frames, video, long definition, and current situation guide in CMS.`,
        scheduledSlot: '00:00',
        triggerDate: todayIso,
        targetSection: 'daily-spotlight',
        spotlightId: selected?.id ?? '',
        isRead: false,
        createdAt: now.toISOString(),
      };
      db.notifications.unshift(midnightNotif);
      created.push(midnightNotif);
      await this.persistNotificationToSupabase(midnightNotif);
    }

    const morningId = `notif-morning-${todayIso}`;
    if (
      shouldEnableMorning &&
      hour >= 6 &&
      !hasCustomForToday &&
      !db.notifications.some((n) => n.id === morningId)
    ) {
      const morningNotif: CmsNotificationRecord = {
        id: morningId,
        notificationType: 'spotlight_morning',
        title: '06:00 AM Morning Spotlight Check',
        message: `Auto-render is currently serving "${selected?.title ?? 'Sample Spotlight'}" for ${todayIso}. Open Daily Spotlight in CMS if you want to publish a custom video or article today.`,
        scheduledSlot: '06:00',
        triggerDate: todayIso,
        targetSection: 'daily-spotlight',
        spotlightId: selected?.id ?? '',
        isRead: false,
        createdAt: now.toISOString(),
      };
      db.notifications.unshift(morningNotif);
      created.push(morningNotif);
      await this.persistNotificationToSupabase(morningNotif);
    }

    if (created.length > 0) {
      db.notifications = db.notifications.slice(0, 100);
      await this.saveDb();
    }

    const effectiveSpotlight = selected
      ? {
          ...selected,
          spotlightDate: selected.autoRenderDaily ? todayIso : selected.spotlightDate,
        }
      : null;

    return {
      todayIso,
      activeSpotlight: effectiveSpotlight,
      createdNotifications: created,
    };
  }

  async listSpotlights(): Promise<DailySpotlightRecord[]> {
    const db = await this.loadDb();
    return db.spotlights
      .filter((s) => !s.isDeleted)
      .sort((a, b) => b.spotlightDate.localeCompare(a.spotlightDate));
  }

  async getTodaySpotlight(now: Date = new Date()): Promise<{
    todayIso: string;
    spotlight: DailySpotlightRecord | null;
  }> {
    const { todayIso, activeSpotlight } = await this.ensureDailyScheduleEvaluated(now);
    return { todayIso, spotlight: activeSpotlight };
  }

  async upsertSpotlight(
    input: Partial<DailySpotlightRecord> & { id?: string; title: string }
  ): Promise<DailySpotlightRecord> {
    const db = await this.loadDb();
    const nowIso = new Date().toISOString();
    const spotlightId = sanitizeSpotlightId(input.id || `spotlight-${Date.now().toString(36)}`, 'spotlight');
    const existingIdx = db.spotlights.findIndex((s) => s.id === spotlightId);
    const existing = existingIdx >= 0 ? db.spotlights[existingIdx] : null;

    const validStatus: DailySpotlightStatus =
      input.status === 'draft' || input.status === 'archived' ? input.status : 'published';

    const rawFrames = Array.isArray(input.frames) ? input.frames : existing?.frames ?? [];
    const normalizedFrames: SpotlightFrameRecord[] = rawFrames
      .filter((f) => !f.isDeleted)
      .map((frame, index) => normalizeFrame(frame, spotlightId, index, nowIso));

    const nextRecord: DailySpotlightRecord = {
      id: spotlightId,
      spotlightDate:
        typeof input.spotlightDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.spotlightDate)
          ? input.spotlightDate
          : existing?.spotlightDate ?? formatLocalDateIso(),
      title: String(input.title || existing?.title || 'Today’s Constitution Spotlight').trim(),
      subtitle: String(input.subtitle ?? existing?.subtitle ?? '').trim(),
      articleNumber: String(input.articleNumber ?? existing?.articleNumber ?? 'Article 21').trim(),
      bookId: String(input.bookId ?? existing?.bookId ?? 'constitution-india'),
      chapterId: String(input.chapterId ?? existing?.chapterId ?? 'ind-preamble-rights'),
      clauseId: String(input.clauseId ?? existing?.clauseId ?? 'ind-art-21'),
      coverImageUrl:
        typeof input.coverImageUrl === 'string' && input.coverImageUrl.trim()
          ? input.coverImageUrl.trim()
          : existing?.coverImageUrl,
      status: validStatus,
      autoRenderDaily:
        typeof input.autoRenderDaily === 'boolean'
          ? input.autoRenderDaily
          : existing?.autoRenderDaily ?? true,
      notifyTimeMidnight:
        typeof input.notifyTimeMidnight === 'boolean'
          ? input.notifyTimeMidnight
          : existing?.notifyTimeMidnight ?? true,
      notifyTimeMorning:
        typeof input.notifyTimeMorning === 'boolean'
          ? input.notifyTimeMorning
          : existing?.notifyTimeMorning ?? true,
      versionNumber: (existing?.versionNumber ?? 0) + 1,
      isDeleted: false,
      createdByEmail:
        typeof input.createdByEmail === 'string' && input.createdByEmail
          ? input.createdByEmail
          : existing?.createdByEmail ?? 'mnsimhasima@gmail.com',
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      frames: normalizedFrames,
    };

    if (existingIdx >= 0) {
      db.spotlights[existingIdx] = nextRecord;
    } else {
      db.spotlights.unshift(nextRecord);
    }

    await this.saveDb();
    await this.persistSpotlightToSupabase(nextRecord);
    return nextRecord;
  }

  async softDeleteSpotlight(spotlightId: string): Promise<{ deleted: true; id: string }> {
    const db = await this.loadDb();
    const target = db.spotlights.find((s) => s.id === spotlightId);
    if (!target) {
      throw new Error('Spotlight not found.');
    }
    target.isDeleted = true;
    target.updatedAt = new Date().toISOString();
    await this.saveDb();

    const supabase = this.getSupabase();
    if (supabase) {
      await supabase
        .from('daily_spotlights')
        .update({ is_deleted: true, updated_at: target.updatedAt })
        .eq('id', spotlightId)
        .then(undefined, () => {});
    }
    return { deleted: true, id: spotlightId };
  }

  async listNotifications(now: Date = new Date()): Promise<CmsNotificationRecord[]> {
    await this.ensureDailyScheduleEvaluated(now);
    const db = await this.loadDb();
    return [...db.notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async triggerReminderNow(
    slot: '00:00' | '06:00' = '00:00',
    now: Date = new Date()
  ): Promise<CmsNotificationRecord> {
    const db = await this.loadDb();
    const todayIso = formatLocalDateIso(now);
    const notif: CmsNotificationRecord = {
      id: `notif-manual-${slot === '06:00' ? 'morning' : 'midnight'}-${Date.now().toString(36)}`,
      notificationType: slot === '06:00' ? 'spotlight_morning' : 'spotlight_midnight',
      title:
        slot === '06:00'
          ? '06:00 AM Morning Spotlight Reminder'
          : '12:00 AM Midnight Spotlight Reminder',
      message: `Scheduled ${slot === '06:00' ? '06:00 AM' : '12:00 AM Midnight'} CMS prompt for ${todayIso}: Open Daily Spotlight to publish or update today's frames, video, long definition, and citizen action steps.`,
      scheduledSlot: slot,
      triggerDate: todayIso,
      targetSection: 'daily-spotlight',
      spotlightId: db.spotlights.find((s) => !s.isDeleted)?.id ?? '',
      isRead: false,
      createdAt: now.toISOString(),
    };
    db.notifications.unshift(notif);
    db.notifications = db.notifications.slice(0, 100);
    await this.saveDb();
    await this.persistNotificationToSupabase(notif);
    return notif;
  }

  async markNotificationRead(notifId: string): Promise<CmsNotificationRecord | null> {
    const db = await this.loadDb();
    const target = db.notifications.find((n) => n.id === notifId);
    if (!target) return null;
    target.isRead = true;
    await this.saveDb();
    const supabase = this.getSupabase();
    if (supabase) {
      await supabase
        .from('cms_notifications')
        .update({ is_read: true })
        .eq('id', notifId)
        .then(undefined, () => {});
    }
    return target;
  }

  async markAllNotificationsRead(): Promise<void> {
    const db = await this.loadDb();
    db.notifications.forEach((n) => {
      n.isRead = true;
    });
    await this.saveDb();
    const supabase = this.getSupabase();
    if (supabase) {
      await supabase
        .from('cms_notifications')
        .update({ is_read: true })
        .eq('is_read', false)
        .then(undefined, () => {});
    }
  }

  async saveUploadedMedia(input: {
    spotlightId?: string;
    frameId?: string;
    originalFilename: string;
    mimeType: string;
    base64Data: string;
  }): Promise<{
    assetId: string;
    mediaUrl: string;
    publicUrl: string;
    mimeType: string;
    byteSize: number;
    s3Key?: string;
  }> {
    const normalizedMime = input.mimeType.trim().toLowerCase().split(';')[0];
    const ext = ALLOWED_SPOTLIGHT_MEDIA_MIME_TYPES[normalizedMime];
    if (!ext) {
      throw new Error(
        `Unsupported media format "${input.mimeType}". Upload MP4/WebM/MOV video, MP3/WAV/M4A/OGG audio, or JPG/PNG/WebP image.`
      );
    }

    const base64Clean = input.base64Data.includes(',')
      ? input.base64Data.split(',').pop() ?? ''
      : input.base64Data;
    const buffer = Buffer.from(base64Clean, 'base64');
    if (buffer.byteLength === 0) {
      throw new Error('Uploaded file is empty.');
    }

    const isVideo = normalizedMime.startsWith('video/');
    const isAudio = normalizedMime.startsWith('audio/');
    const maxBytes = isVideo
      ? MAX_SPOTLIGHT_VIDEO_BYTES
      : isAudio
        ? MAX_SPOTLIGHT_AUDIO_BYTES
        : MAX_SPOTLIGHT_IMAGE_BYTES;
    if (buffer.byteLength > maxBytes) {
      throw new Error(
        `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB upload limit.`
      );
    }

    const safeSpot = sanitizeS3Segment(input.spotlightId || 'spotlight', 'spotlight');
    const safeFrame = sanitizeS3Segment(input.frameId || 'frame', 'frame');
    const assetId = `spot-media-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}${ext}`;
    const folder = isVideo ? 'video' : isAudio ? 'audio' : 'image';
    const s3Key = `spotlights/${folder}/${safeSpot}/${safeFrame}-${assetId}`;

    // Always write inside confined data/spotlight-media directory
    await fs.mkdir(this.mediaDir, { recursive: true });
    const resolvedTarget = path.resolve(this.mediaDir, assetId);
    if (!resolvedTarget.startsWith(this.mediaDir + path.sep)) {
      throw new Error('Invalid media filename.');
    }
    await fs.writeFile(resolvedTarget, buffer);

    let publicUrl = `/api/spotlights/media/${encodeURIComponent(assetId)}`;
    if (isSupabaseS3Configured()) {
      try {
        const s3Res = await uploadAudioToSupabaseS3({
          key: s3Key,
          body: buffer,
          contentType: normalizedMime,
        });
        if (s3Res?.publicUrl) {
          publicUrl = s3Res.publicUrl;
        }
      } catch {
        // Keep local stream endpoint active even if remote bucket ACL blocks write
      }
    }

    const db = await this.loadDb();
    db.mediaAssets[assetId] = {
      assetId,
      fileName: input.originalFilename.slice(0, 180) || assetId,
      mimeType: normalizedMime,
      byteSize: buffer.byteLength,
      s3Key,
      publicUrl,
      createdAt: new Date().toISOString(),
    };
    await this.saveDb();

    return {
      assetId,
      mediaUrl: `/api/spotlights/media/${encodeURIComponent(assetId)}`,
      publicUrl,
      mimeType: normalizedMime,
      byteSize: buffer.byteLength,
      s3Key,
    };
  }

  async readMediaAsset(assetId: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
    const cleanId = path.basename(assetId);
    if (!/^[a-zA-Z0-9._-]{1,140}$/.test(cleanId)) {
      return null;
    }

    // Serve built-in deterministic sample WAV audio for the seeded spotlight frames
    if (cleanId.startsWith('sample-audio-') && cleanId.endsWith('.wav')) {
      return {
        buffer: synthesizeSampleAudioWav(cleanId, 2.8),
        mimeType: 'audio/wav',
      };
    }

    const db = await this.loadDb();
    const meta = db.mediaAssets[cleanId];
    const resolved = path.resolve(this.mediaDir, cleanId);
    if (resolved.startsWith(this.mediaDir + path.sep)) {
      try {
        const buffer = await fs.readFile(resolved);
        return {
          buffer,
          mimeType: meta?.mimeType || guessMimeFromFilename(cleanId),
        };
      } catch {
        // Fall through to Supabase S3
      }
    }

    if (meta?.s3Key) {
      const s3Obj = await downloadAudioFromSupabaseS3(meta.s3Key);
      if (s3Obj) {
        return {
          buffer: s3Obj.buffer,
          mimeType: meta.mimeType || s3Obj.contentType,
        };
      }
    }

    return null;
  }
}

function guessMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

export const spotlightStore = new SpotlightStore();
