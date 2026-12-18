import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { PlansStore } from './plansStore.ts';

const tempDirs: string[] = [];

async function createTempPlansStore(): Promise<PlansStore> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'plans-store-test-'));
  tempDirs.push(dir);
  return new PlansStore({
    fallbackFilePath: path.join(dir, 'plans-fallback.json'),
    mediaDir: path.join(dir, 'plan-media'),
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

describe('PlansStore (Dynamic Categories, Plans, Progress & Media Security)', () => {
  it('seeds 4 primary categories and 18 sub-categories plus sample video & 365-day plans', async () => {
    const store = await createTempPlansStore();
    const bootstrap = await store.getBootstrap(true);

    const parentCategories = bootstrap.categories.filter((c) => !c.parentId);
    const subCategories = bootstrap.categories.filter((c) => Boolean(c.parentId));

    assert.equal(parentCategories.length, 4);
    assert.deepEqual(
      parentCategories.map((c) => c.name),
      ['Constitution', 'Law', 'Ambedkar Books', 'Case Laws']
    );
    assert.equal(subCategories.length, 18);

    const caseLawPlan = bootstrap.plans.find((p) => p.id === 'plan-landmark-case-laws');
    assert.ok(caseLawPlan);
    assert.equal(caseLawPlan.status, 'published');
    assert.equal(caseLawPlan.hasVideo, true);
    assert.equal(caseLawPlan.days.length, 5);
    assert.equal(caseLawPlan.days[0].explanationVideoUrl, '/media/plans/sample-plan-kesavananda.mp4');

    const constitution365 = bootstrap.plans.find((p) => p.id === 'plan-constitution-365');
    assert.ok(constitution365);
    assert.equal(constitution365.durationDays, 365);
    assert.equal(constitution365.days.length, 7);
    assert.equal(constitution365.hasVideo, true);

    const publishedOnly = await store.getBootstrap(false);
    assert.equal(
      publishedOnly.plans.some((p) => p.status !== 'published'),
      false
    );
  });

  it('supports dynamic category & sub-category creation, reordering, and cascade soft-delete', async () => {
    const store = await createTempPlansStore();

    const parent = await store.upsertCategory({
      id: 'cat-governance',
      name: 'Administrative Governance',
      colorToken: 'sapphire',
      description: 'Municipal and executive governance frameworks.',
    });
    assert.equal(parent.parentId, null);

    const sub = await store.upsertCategory({
      id: 'cat-tribunals',
      parentId: parent.id,
      name: 'Administrative Tribunals',
      colorToken: 'cobalt',
    });
    assert.equal(sub.parentId, parent.id);

    const reordered = await store.reorderCategories(['cat-law', 'cat-constitution', 'cat-ambedkar-books', 'cat-case-laws', parent.id]);
    assert.equal(reordered.find((c) => c.id === 'cat-law')?.displayOrder, 1);
    assert.equal(reordered.find((c) => c.id === 'cat-constitution')?.displayOrder, 2);

    await store.deleteCategory(parent.id);
    const activeCats = await store.listCategories(true);
    assert.equal(activeCats.some((c) => c.id === parent.id), false);
    assert.equal(activeCats.some((c) => c.id === sub.id), false);
  });

  it('creates plans with daily video/article flow and transitions through Reviewer approval', async () => {
    const store = await createTempPlansStore();

    const created = await store.upsertPlan({
      id: 'plan-bns-test',
      title: 'Bharatiya Nyaya Sanhita Quick Guide',
      subtitle: '3-day comparative criminal law module',
      categoryIds: ['cat-law'],
      subCategoryIds: ['cat-law-bns'],
      durationDays: 3,
      status: 'in_review',
      authorName: 'Prof. Legal Scholar',
      days: [
        {
          id: 'bns-day-1',
          planId: 'plan-bns-test',
          dayNumber: 1,
          title: 'Foundations of BNS',
          subtitle: 'Transition from IPC to BNS',
          commentaryText: 'Detailed overview of community service and reformed offences.',
          explanationVideoUrl: '/media/plans/sample-plan-rights.mp4',
          videoDurationSec: 45,
          authorNote: 'Review statutory tables carefully.',
          estimatedMinutes: 6,
          versionNumber: 1,
          isDeleted: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          items: [
            {
              id: 'bns-day-1-item-1',
              planDayId: 'bns-day-1',
              planId: 'plan-bns-test',
              itemOrder: 1,
              itemType: 'law_section',
              title: 'Criminal Procedure Safeguards',
              subtitle: 'Arrest & Bail Protections',
              bookId: 'criminal-procedure-code',
              chapterId: 'crim-safeguards',
              clauseId: 'crim-1',
              articleRef: 'Section 35 BNSS',
              caseName: 'Arnesh Kumar v. State of Bihar',
              legalSections: 'BNSS Section 35 / Article 22',
              previousContext: 'Unchecked arrest discretion.',
              legalIssues: 'Whether automatic arrest violates liberty.',
              resolution: 'Notice before arrest is mandatory for offences up to 7 years.',
              readingText: 'Police must record reasons in writing before arrest.',
              durationMinutes: 4,
              isDeleted: false,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        },
      ],
    });

    assert.equal(created.status, 'in_review');
    assert.equal(created.hasVideo, true);

    const changesRequested = await store.reviewPlan(created.id, {
      status: 'changes_requested',
      reviewNotes: 'Add bail citation notes.',
      reviewedByEmail: 'reviewer@constitutionlaw.org',
    });
    assert.equal(changesRequested.status, 'changes_requested');

    const published = await store.reviewPlan(created.id, {
      status: 'published',
      reviewNotes: 'Approved for readers.',
      reviewedByEmail: 'reviewer@constitutionlaw.org',
    });
    assert.equal(published.status, 'published');
  });

  it('tracks user solo/group subscriptions, item progress, and increments completionCount once', async () => {
    const store = await createTempPlansStore();
    const initialPlan = await store.getPlanById('plan-landmark-case-laws');
    assert.ok(initialPlan);
    const startingCompletions = initialPlan.completionCount;

    const sub = await store.upsertSubscription({
      userId: 'scholar-101',
      planId: 'plan-landmark-case-laws',
      studyMode: 'group',
      visibleToFriends: true,
      isSaved: true,
    });
    assert.equal(sub.studyMode, 'group');
    assert.equal(sub.visibleToFriends, true);
    assert.equal(sub.isSaved, true);
    assert.equal(sub.status, 'active');

    const firstDay = initialPlan.days[0];
    const firstItem = firstDay.items[0];
    await store.setPlanItemProgress({
      userId: 'scholar-101',
      planId: initialPlan.id,
      planDayId: firstDay.id,
      planDayItemId: firstItem.id,
      isCompleted: true,
    });

    const completed = await store.upsertSubscription({
      userId: 'scholar-101',
      planId: initialPlan.id,
      status: 'completed',
      rating: 5,
    });
    assert.equal(completed.status, 'completed');
    assert.equal(completed.rating, 5);

    // Repeating completion should not double-increment completionCount
    await store.upsertSubscription({
      userId: 'scholar-101',
      planId: initialPlan.id,
      status: 'completed',
      rating: 4,
    });

    const updatedPlan = await store.getPlanById(initialPlan.id);
    assert.equal(updatedPlan?.completionCount, startingCompletions + 1);

    const userState = await store.getUserPlanState('scholar-101');
    assert.equal(userState.subscriptions.length, 1);
    assert.equal(userState.progress.length, 1);
    assert.equal(userState.progress[0].isCompleted, true);
  });

  it('enforces allowed media MIME types and path-confinement on uploads and reads', async () => {
    const store = await createTempPlansStore();

    await assert.rejects(
      () =>
        store.saveUploadedMedia({
          planId: 'plan-landmark-case-laws',
          originalFilename: 'payload.html',
          mimeType: 'text/html',
          base64Data: Buffer.from('<script>alert(1)</script>').toString('base64'),
        }),
      /Unsupported media type/
    );

    const uploaded = await store.saveUploadedMedia({
      planId: 'plan-landmark-case-laws',
      originalFilename: 'explainer.mp4',
      mimeType: 'video/mp4',
      base64Data: Buffer.from('ftypmp42samplevideo').toString('base64'),
    });
    assert.match(uploaded.mediaUrl, /^\/api\/plans\/media\/plan-media-.*\.mp4$/);

    const readOk = await store.readMediaAsset(uploaded.assetId);
    assert.ok(readOk);
    assert.equal(readOk.mimeType, 'video/mp4');

    const traversal = await store.readMediaAsset('../../etc/passwd');
    assert.equal(traversal, null);
  });
});
