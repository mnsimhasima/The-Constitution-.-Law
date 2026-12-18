import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { SpotlightStore, synthesizeSampleAudioWav } from './spotlightStore.ts';

const tempDirs: string[] = [];

async function createIsolatedSpotlightStore(): Promise<SpotlightStore> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotlight-store-test-'));
  tempDirs.push(dir);
  return new SpotlightStore({
    fallbackFilePath: path.join(dir, 'spotlights.json'),
    mediaDir: path.join(dir, 'media'),
    forceLocalFallback: true,
  });
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }
});

describe('SpotlightStore (Daily Spotlight, Frames, Video/Audio Upload & 12:00 AM Notifications)', () => {
  it('seeds a complete 6-frame Sample Daily Spotlight with overview, videos, long definition, actual article, and current situation', async () => {
    const store = await createIsolatedSpotlightStore();
    const { spotlight } = await store.getTodaySpotlight(new Date('2026-11-24T00:05:00'));

    assert.ok(spotlight);
    assert.equal(spotlight.frames.length, 6);
    assert.deepEqual(
      spotlight.frames.map((f) => f.frameType),
      ['overview', 'video', 'long_definition', 'actual_article', 'current_situation', 'video']
    );
    assert.equal(spotlight.frames[1].mediaUrl, '/media/sample-spotlight-intro.mp4');
    assert.ok(spotlight.frames[2].bodyText.length > 200);
    assert.ok(spotlight.frames[4].currentContext.length > 20);
    assert.ok(spotlight.frames[4].actionDoNow.length > 20);
    assert.ok(spotlight.frames[4].actionCanDo.length > 20);
    assert.ok(spotlight.frames[4].actionWillDo.length > 20);
  });

  it('auto-generates 12:00 AM midnight and 06:00 AM CMS reminder notifications once per day without duplicates', async () => {
    const store = await createIsolatedSpotlightStore();

    const midnightDate = new Date('2026-11-24T00:02:00');
    const firstCheck = await store.listNotifications(midnightDate);
    assert.equal(firstCheck.length, 1);
    assert.equal(firstCheck[0].scheduledSlot, '00:00');
    assert.equal(firstCheck[0].isRead, false);

    // Calling again at 02:00 should not duplicate the 00:00 notification
    const secondCheck = await store.listNotifications(new Date('2026-11-24T02:00:00'));
    assert.equal(secondCheck.length, 1);

    // At 06:15 AM without a custom spotlight created yet, adds the 06:00 AM follow-up
    const morningCheck = await store.listNotifications(new Date('2026-11-24T06:15:00'));
    assert.equal(morningCheck.length, 2);
    assert.ok(morningCheck.some((n) => n.scheduledSlot === '06:00'));

    await store.markNotificationRead(morningCheck[0].id);
    const afterRead = await store.listNotifications(new Date('2026-11-24T06:20:00'));
    assert.equal(afterRead.find((n) => n.id === morningCheck[0].id)?.isRead, true);
  });

  it('persists custom CMS spotlights with reordered frames and prioritizes today’s custom spotlight in auto-render', async () => {
    const store = await createIsolatedSpotlightStore();
    const today = '2026-11-25';

    const saved = await store.upsertSpotlight({
      id: 'custom-art-19-today',
      spotlightDate: today,
      title: 'Article 19: Freedom of Speech & Civic Press',
      subtitle: 'Custom CMS spotlight created after midnight notification.',
      articleNumber: 'Article 19',
      bookId: 'constitution-india',
      chapterId: 'ind-preamble-rights',
      clauseId: 'ind-art-19',
      status: 'published',
      autoRenderDaily: true,
      notifyTimeMidnight: true,
      notifyTimeMorning: true,
      frames: [
        {
          id: 'c1',
          spotlightId: 'custom-art-19-today',
          frameOrder: 1,
          frameType: 'overview',
          kicker: 'Opening',
          title: 'Freedom of Speech',
          bodyText: 'Intro text',
          actionDoNow: '',
          actionCanDo: '',
          actionWillDo: '',
          currentContext: '',
          durationSec: 20,
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'c2',
          spotlightId: 'custom-art-19-today',
          frameOrder: 2,
          frameType: 'video',
          kicker: 'Video',
          title: 'Press Freedom Clip',
          bodyText: 'Briefing',
          actionDoNow: '',
          actionCanDo: '',
          actionWillDo: '',
          currentContext: '',
          mediaUrl: '/media/sample-spotlight-intro.mp4',
          mediaMimeType: 'video/mp4',
          durationSec: 2,
          createdAt: '',
          updatedAt: '',
        },
      ],
    });

    assert.equal(saved.frames.length, 2);
    const active = await store.getTodaySpotlight(new Date(`${today}T08:00:00`));
    assert.equal(active.spotlight?.id, 'custom-art-19-today');
  });

  it('stores uploaded video/audio securely inside confined media directory and blocks path traversal', async () => {
    const store = await createIsolatedSpotlightStore();
    const fakeMp4Base64 = Buffer.from('00000018ftypmp42', 'utf-8').toString('base64');

    const uploaded = await store.saveUploadedMedia({
      spotlightId: 'spot-1',
      frameId: 'frame-2',
      originalFilename: 'briefing.mp4',
      mimeType: 'video/mp4',
      base64Data: `data:video/mp4;base64,${fakeMp4Base64}`,
    });

    assert.ok(uploaded.assetId.endsWith('.mp4'));
    const readBack = await store.readMediaAsset(uploaded.assetId);
    assert.ok(readBack);
    assert.equal(readBack.mimeType, 'video/mp4');

    const traversal = await store.readMediaAsset('../../package.json');
    assert.equal(traversal, null);

    const wav = synthesizeSampleAudioWav('sample-audio-overview.wav', 1.5);
    assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
  });
});
