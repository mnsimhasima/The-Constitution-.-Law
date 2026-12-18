import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getSupabaseAudioBucket,
  getSupabaseBrowserClient,
  isSupabaseBrowserConfigured,
  mapAudioAssetRow,
  mapBookEditionRow,
  mapContentNodeRow,
  mapMasterBookRow,
  sanitizeSupabaseStoragePath,
  setSupabaseBrowserConfig,
  SUPABASE_AUDIO_BUCKET,
  uploadAudioToSupabaseStorageBucket,
} from './supabaseBrowserClient.ts';

test('supabaseBrowserClient exposes Constitution Files bucket, maps audio_url rows, and enforces storage API signatures', async () => {
  setSupabaseBrowserConfig(null);
  assert.equal(SUPABASE_AUDIO_BUCKET, 'Constitution Files');
  assert.equal(getSupabaseAudioBucket(), 'Constitution Files');
  assert.equal(isSupabaseBrowserConfigured(), false);
  assert.equal(getSupabaseBrowserClient(), null);

  // Unconfigured storage upload returns { data: null, error } matching Supabase Storage signature
  const unconfiguredUpload = await uploadAudioToSupabaseStorageBucket({
    file: new Blob(['RIFF'], { type: 'audio/wav' }),
    objectPath: '/books-structures/audio/test.wav',
  });
  assert.equal(unconfiguredUpload.data, null);
  assert.ok(unconfiguredUpload.error?.message);

  assert.equal(
    sanitizeSupabaseStoragePath('///books-structures/../chapter//audio.wav'),
    'books-structures/chapter/audio.wav'
  );

  setSupabaseBrowserConfig({
    url: 'https://example.supabase.co',
    anonKey: 'anon-test-key',
    audioBucket: 'Constitution Files',
  });
  assert.equal(isSupabaseBrowserConfigured(), true);
  assert.ok(getSupabaseBrowserClient());
  setSupabaseBrowserConfig(null);
  assert.equal(isSupabaseBrowserConfigured(), false);

  const mb = mapMasterBookRow({
    id: 'mb-coi',
    slug: 'constitution-of-india',
    book_type: 'constitutional',
    canonical_title: 'Constitution of India',
    jurisdiction: 'Republic of India',
    enactment_year: '1950',
    cover_tone: 'cobalt',
    glossary_json: [],
    version_number: 3,
    is_deleted: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
  });
  assert.equal(mb.id, 'mb-coi');
  assert.equal(mb.bookType, 'constitutional');
  assert.equal(mb.versionNumber, 3);

  const ed = mapBookEditionRow({
    id: 'ed-coi-te',
    master_book_id: 'mb-coi',
    language_code: 'te',
    language_name: 'Telugu',
    native_language_name: 'తెలుగు',
    title: 'భారత రాజ్యాంగం',
    subtitle: 'తెలుగు ఎడిషన్',
    description: 'రాజ్యాంగ వివరణ',
    audio_url: 'https://example.supabase.co/storage/v1/object/public/Constitution%20Files/audio/ed-coi-te.wav',
    narrator_name: 'Dr. Ravi',
    status: 'published',
    version_number: 2,
    is_deleted: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
  });
  assert.equal(ed.masterBookId, 'mb-coi');
  assert.equal(ed.languageCode, 'te');
  assert.ok(ed.descriptionAudioUrl?.includes('Constitution%20Files'));

  const chNode = mapContentNodeRow({
    id: 'ch-part3',
    edition_id: 'ed-coi-te',
    parent_node_id: null,
    node_type: 'chapter',
    node_order: 1,
    node_number: 'Part III',
    title: 'Fundamental Rights',
    audio_url: '/api/books-structures/audio/ch-1',
    version_number: 2,
    is_deleted: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
  });
  assert.equal(chNode.nodeType, 'chapter');
  assert.equal(chNode.overviewAudioUrl, '/api/books-structures/audio/ch-1');

  const node = mapContentNodeRow({
    id: 'node-art-21',
    edition_id: 'ed-coi-te',
    parent_node_id: 'ch-part3',
    node_type: 'article',
    node_order: 4,
    node_number: 'Article 21',
    title: 'Protection of Life and Personal Liberty',
    definition: 'No person shall be deprived of life or personal liberty except according to procedure established by law.',
    purpose_background: 'Core fundamental right.',
    deep_explanation: 'Expanded by Maneka Gandhi & Puttaswamy.',
    practical_examples: 'Right to privacy.',
    estimated_minutes: 6,
    audio_url: '/api/books-structures/audio/a-fallback',
    definition_audio_url: '/api/books-structures/audio/a1',
    explanation_audio_url: '/api/books-structures/audio/a2',
    audio_duration_sec: 120,
    version_number: 5,
    is_deleted: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
  });
  assert.equal(node.nodeType, 'article');
  assert.equal(node.parentNodeId, 'ch-part3');
  assert.equal(node.nodeOrder, 4);
  assert.equal(node.versionNumber, 5);
  assert.equal(node.fullAudioUrl, '/api/books-structures/audio/a-fallback');

  const asset = mapAudioAssetRow({
    id: 'aud-1',
    entity_type: 'legal_unit',
    entity_id: 'node-art-21',
    block_role: 'unit_full',
    original_filename: 'art-21.wav',
    s3_bucket: 'Constitution Files',
    s3_key: 'books-structures/legal_unit/node-art-21/unit_full/art-21.wav',
    storage_url: '/api/books-structures/audio/aud-1',
    mime_type: 'audio/wav',
    byte_size: 48000,
    duration_sec: 32,
    sha256_checksum: 'deadbeef',
    uploaded_by_uid: 'admin-1',
    created_at: '2026-01-01T00:00:00Z',
  });
  assert.equal(asset.id, 'aud-1');
  assert.equal(asset.entityId, 'node-art-21');
  assert.equal(asset.blockRole, 'unit_full');
  assert.equal(asset.originalFilename, 'art-21.wav');
  assert.equal(asset.s3Bucket, 'Constitution Files');
});
