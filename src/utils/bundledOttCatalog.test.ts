import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMasterBooksFallbackCatalog,
  getBundledEditionDetailTree,
  getBundledGlossaryForBook,
  getBundledMasterBooksWithEditions,
  synthesizeBrowserWavBlob,
} from './bundledOttCatalog.ts';

describe('bundledOttCatalog offline APK fallback', () => {
  it('provides all bundled Master Books with multilingual editions and non-empty chapters', () => {
    const masters = getBundledMasterBooksWithEditions();
    assert.ok(masters.length >= 4, `Expected at least 4 bundled master books, got ${masters.length}`);

    const india = masters.find((m) => m.id === 'mb-constitution-india');
    assert.ok(india, 'Constitution of India master book must be present');
    assert.ok(india.editions.length >= 2, 'Constitution of India must include multiple language editions');
    assert.ok(india.editions[0].chapterCount > 0, 'First edition must have chapters');
  });

  it('reconstructs complete edition detail trees with sorted chapters and legal units offline', () => {
    const masters = getBundledMasterBooksWithEditions();
    const firstEditionId = masters[0].editions[0].id;
    const tree = getBundledEditionDetailTree(firstEditionId);

    assert.ok(tree, 'Edition detail tree should resolve from bundled catalog');
    assert.equal(tree.edition.id, firstEditionId);
    assert.ok(tree.chapters.length > 0, 'Tree should contain chapters');
    assert.ok(tree.chapters[0].units.length > 0, 'First chapter should contain legal units');
  });

  it('never returns an empty catalog when offline packages list is empty', () => {
    const fallback = buildMasterBooksFallbackCatalog([]);
    assert.ok(fallback.length >= 4);
  });

  it('resolves bundled legal glossary definitions for ReaderView offline', () => {
    const glossary = getBundledGlossaryForBook('constitution-india', 'Constitution of India');
    assert.ok(glossary.matchedMasterBook);
    assert.ok(glossary.terms.length > 0, 'Should return seeded legal glossary terms');
  });

  it('synthesizes a valid RIFF/WAVE audio blob in pure JS', async () => {
    const blob = synthesizeBrowserWavBlob('synth-test-chapter', 1.5);
    assert.equal(blob.type, 'audio/wav');
    assert.ok(blob.size > 44, 'WAV blob must include header + PCM samples');
    const header = new TextDecoder().decode(await blob.slice(0, 4).arrayBuffer());
    assert.equal(header, 'RIFF');
  });
});
