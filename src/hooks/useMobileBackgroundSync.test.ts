import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { OttCatalogStore } from '../server/ottCatalogStore.ts';
import type { StorageLike } from '../utils/bookIndexSync.ts';
import {
  createInMemoryOttVaultStore,
  downloadEditionToOfflineVault,
} from '../utils/ottOfflineVault.ts';
import {
  runMobileDeltaSyncCycle,
  verifyLocalContentVersions,
} from './useMobileBackgroundSync.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test('useMobileBackgroundSync Delta-Sync downloads missing tracked editions, applies newer chapter/unit versions, and recovers missing local audio blobs', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mobile-bg-sync-'));
  const serverStore = new OttCatalogStore({
    dbFilePath: path.join(dir, 'ott-catalog.json'),
    audioDir: path.join(dir, 'audio-uploads'),
  });
  const vault = createInMemoryOttVaultStore();
  const storage = createMemoryStorage();

  try {
    const coiTree = await serverStore.getEditionTree('ed-coi-en');
    assert.ok(coiTree);

    const mockFetchBlob = async (url: string) =>
      new Blob([`audio-payload:${url}`], { type: 'audio/wav' });

    // Seed local vault with Constitution of India (English)
    const initialPkg = await downloadEditionToOfflineVault({
      tree: coiTree,
      vault,
      fetchAudioBlob: mockFetchBlob,
    });

    // Simulate a missing audio blob locally even though version numbers match
    const existingAudioUrl = initialPkg.units.find((u) => u.fullUnitAudioUrl)?.fullUnitAudioUrl;
    assert.ok(existingAudioUrl);
    await vault.deleteAudioBlob(existingAudioUrl);

    let deltaCallCount = 0;

    // 1. Startup Delta-Sync:
    //    - Tracks missing edition 'ed-rti-en' -> downloads full tree into vault
    //    - Detects missing audio blob on 'ed-coi-en' -> recovers it without calling /sync/delta
    const startupResult = await runMobileDeltaSyncCycle({
      trigger: 'startup',
      vault,
      storage,
      fallbackBooks: [],
      trackedEditionIds: ['ed-coi-en', 'ed-rti-en'],
      fetchMobileLibrary: async () => ({
        version: 'v-startup-1',
        etag: 'W/"etag-1"',
        notModified: false,
        books: await serverStore.buildMobileLibraryBooks(),
      }),
      fetchVersionManifest: (ids) => serverStore.getVersionManifest(ids),
      postDeltaSync: async (req) => {
        deltaCallCount += 1;
        return serverStore.computeDeltaSync(req);
      },
      fetchEditionTree: (editionId) => serverStore.getEditionTree(editionId),
      fetchAudioBlob: mockFetchBlob,
    });

    assert.equal(deltaCallCount, 0);
    assert.equal(startupResult.missingTrackedCount, 1);
    assert.equal(startupResult.report.hasChanges, true);
    assert.ok(startupResult.packages.some((p) => p.editionId === 'ed-rti-en'));
    assert.ok(await vault.getAudioBlob(existingAudioUrl));
    assert.equal(startupResult.catalogIndex?.etag, 'W/"etag-1"');

    // 2. CMS adds a new chapter & article on server while device is offline
    const newCh = await serverStore.createChapter('ed-coi-en', {
      chapterNumber: 'Part IV-A',
      title: 'Fundamental Duties',
      overviewDefinition: 'Civic duties added to the Constitution.',
    });
    const newUnit = await serverStore.createLegalUnit(newCh.id, {
      unitNumber: 'Article 51A',
      title: 'Fundamental Duties of Citizens',
      definition: 'To abide by the Constitution and respect its ideals and institutions.',
    });

    // Verify helper flags ONLY ed-coi-en as stale while ed-rti-en stays up to date
    const prePlan = await verifyLocalContentVersions({
      localPackages: await vault.listPackages(),
      vault,
      trackedEditionIds: ['ed-coi-en', 'ed-rti-en'],
      fetchVersionManifest: (ids) => serverStore.getVersionManifest(ids),
    });
    assert.equal(prePlan.missingTrackedEditionIds.length, 0);
    assert.equal(prePlan.stalePackages.length, 1);
    assert.equal(prePlan.stalePackages[0].editionId, 'ed-coi-en');
    assert.equal(prePlan.upToDateEditionCount, 1);

    // 3. Network reconnect ('online-return') triggers Delta-Sync for the newer chapter/article
    const reconnectResult = await runMobileDeltaSyncCycle({
      trigger: 'online-return',
      vault,
      storage,
      fallbackBooks: [],
      trackedEditionIds: ['ed-coi-en', 'ed-rti-en'],
      fetchMobileLibrary: async ({ etag }) => ({
        etag,
        notModified: true,
        books: [],
      }),
      fetchVersionManifest: (ids) => serverStore.getVersionManifest(ids),
      postDeltaSync: async (req) => {
        deltaCallCount += 1;
        return serverStore.computeDeltaSync(req);
      },
      fetchEditionTree: (editionId) => serverStore.getEditionTree(editionId),
      fetchAudioBlob: mockFetchBlob,
    });

    assert.equal(deltaCallCount, 1);
    assert.equal(reconnectResult.report.trigger, 'online-return');
    assert.equal(reconnectResult.report.addedChaptersCount, 1);
    assert.equal(reconnectResult.report.addedUnitsCount, 1);
    assert.equal(reconnectResult.report.skippedUpToDateEditions, 1);

    const updatedCoi = await vault.getPackage('ed-coi-en');
    assert.ok(updatedCoi);
    assert.ok(updatedCoi.chapters.some((c) => c.id === newCh.id));
    assert.ok(updatedCoi.units.some((u) => u.id === newUnit.id));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
