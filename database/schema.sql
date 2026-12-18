-- =============================================================================
-- CONSTITUTION & LAW — UNIFIED SUPABASE POSTGRESQL + S3 DATABASE SCHEMA
-- Single Source of Truth:
--   1. master_books           (Parent grouping — Constitutional, General Law, Biography)
--   2. book_editions          (Manually authored language variants — zero auto-translation)
--   3. content_nodes          (Single unified hierarchical table for Chapters, Articles,
--                              Sections, and Sub-sections / Topics with inline versioning)
--   4. audio_assets           (Strict 1-to-1 manual audio uploads stored in Supabase S3)
--   5. content_audio_metadata (Per-node audio metadata linked 1-to-1 to S3 audio files)
--   6. Platform CMS & Reader tables (cms_books, audio_tracks, staff_roles, user_directory,
--      community_posts, support_tickets, audit_logs, sources_rights, system_settings,
--      user_profiles, user_notes, user_annotations, user_custom_books)
--
-- Legacy synchronization tables (sync_change_log, device_offline_subscriptions)
-- and split tables (chapters, content_units) have been removed.
-- Incremental offline Delta-Sync is powered directly by version_number,
-- updated_at, and is_deleted columns on master_books, book_editions, and
-- content_nodes.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Remove any legacy split or synchronization tables
DROP TABLE IF EXISTS sync_change_log CASCADE;
DROP TABLE IF EXISTS device_offline_subscriptions CASCADE;
DROP TABLE IF EXISTS content_units CASCADE;
DROP TABLE IF EXISTS chapters CASCADE;

-- -----------------------------------------------------------------------------
-- 1. ENUMERATIONS (Idempotent for Supabase SQL Editor / Migrations)
-- -----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE book_structure_type AS ENUM ('constitutional', 'general_law', 'biography');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE content_node_type AS ENUM ('chapter', 'article', 'section', 'topic');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE publication_status AS ENUM ('draft', 'in_review', 'published', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE audio_entity_type AS ENUM ('edition', 'content_node', 'chapter', 'legal_unit', 'cms_clause');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE audio_block_role AS ENUM (
    'book_description',
    'chapter_overview',
    'unit_definition',
    'unit_purpose',
    'unit_explanation',
    'unit_examples',
    'unit_full'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- -----------------------------------------------------------------------------
-- 2. MASTER BOOKS (Parent Book Grouping — No Auto-Translation)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS master_books (
  id                TEXT PRIMARY KEY,
  slug              VARCHAR(140)        NOT NULL UNIQUE,
  book_type         book_structure_type NOT NULL DEFAULT 'constitutional',
  canonical_title   VARCHAR(240)        NOT NULL,
  jurisdiction      VARCHAR(140)        NOT NULL DEFAULT 'Republic of India',
  enactment_year    VARCHAR(32)         NOT NULL DEFAULT '1950',
  cover_image_url   TEXT,
  cover_tone        VARCHAR(32)         NOT NULL DEFAULT 'cobalt',
  audio_url         TEXT,               -- Optional master book overview/trailer S3 audio URL
  glossary_json     JSONB               NOT NULL DEFAULT '[]'::jsonb,

  -- Inline Sync & Versioning Metadata
  version_number    INTEGER             NOT NULL DEFAULT 1,
  is_deleted        BOOLEAN             NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ         NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ         NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_master_books_type_active
  ON master_books (book_type, is_deleted)
  WHERE is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_master_books_sync
  ON master_books (id, version_number, updated_at);

-- -----------------------------------------------------------------------------
-- 3. BOOK EDITIONS (Manually Authored Language Variants — Independent Text & Audio)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS book_editions (
  id                     TEXT PRIMARY KEY,
  master_book_id         TEXT               NOT NULL REFERENCES master_books(id) ON DELETE CASCADE,
  language_code          VARCHAR(12)        NOT NULL,
  language_name          VARCHAR(64)        NOT NULL,
  native_language_name   VARCHAR(80)        NOT NULL,
  title                  VARCHAR(260)       NOT NULL,
  subtitle               VARCHAR(400)       NOT NULL DEFAULT '',
  description            TEXT               NOT NULL DEFAULT '',
  audio_url              TEXT,              -- Primary 1-to-1 Supabase S3 edition overview audio URL
  description_audio_url  TEXT,              -- 1-to-1 Supabase S3 Book Overview audio URL
  cover_image_url        TEXT,
  narrator_name          VARCHAR(140)       NOT NULL DEFAULT '',
  status                 publication_status NOT NULL DEFAULT 'published',

  -- Inline Sync & Versioning Metadata
  version_number         INTEGER            NOT NULL DEFAULT 1,
  is_deleted             BOOLEAN            NOT NULL DEFAULT FALSE,
  created_at             TIMESTAMPTZ        NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ        NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_book_edition_master_language UNIQUE (master_book_id, language_code)
);

CREATE INDEX IF NOT EXISTS idx_book_editions_master_lang
  ON book_editions (master_book_id, language_code, is_deleted);

CREATE INDEX IF NOT EXISTS idx_book_editions_sync
  ON book_editions (id, version_number, updated_at);

-- -----------------------------------------------------------------------------
-- 4. CONTENT NODES (Single Unified Hierarchical Table)
--    Handles Chapters, Articles, Sections, and Biography Sub-sections / Topics
--    with inline sync versioning and strict 1-to-1 Supabase S3 audio URLs.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS content_nodes (
  id                     TEXT PRIMARY KEY,
  edition_id             TEXT              NOT NULL REFERENCES book_editions(id) ON DELETE CASCADE,
  parent_node_id         TEXT              REFERENCES content_nodes(id) ON DELETE CASCADE,
  node_type              content_node_type NOT NULL,
  node_order             INTEGER           NOT NULL DEFAULT 1,
  node_number            VARCHAR(80)       NOT NULL,
  title                  VARCHAR(260)      NOT NULL,

  -- Structured Text Blocks
  definition             TEXT              NOT NULL DEFAULT '',
  purpose_background     TEXT              NOT NULL DEFAULT '',
  deep_explanation       TEXT              NOT NULL DEFAULT '',
  practical_examples     TEXT              NOT NULL DEFAULT '',
  estimated_minutes      INTEGER           NOT NULL DEFAULT 5,

  -- Strictly 1-to-1 Bound Supabase S3 Manual Audio URLs (Zero AI TTS)
  audio_url              TEXT,
  overview_audio_url     TEXT,
  definition_audio_url   TEXT,
  purpose_audio_url      TEXT,
  explanation_audio_url  TEXT,
  examples_audio_url     TEXT,
  full_audio_url         TEXT,
  audio_duration_sec     INTEGER           NOT NULL DEFAULT 0,

  -- Inline Sync & Versioning Metadata (Direct Delta-Sync)
  version_number         INTEGER           NOT NULL DEFAULT 1,
  is_deleted             BOOLEAN           NOT NULL DEFAULT FALSE,
  created_at             TIMESTAMPTZ       NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ       NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_content_node_hierarchy CHECK (
    (node_type = 'chapter' AND parent_node_id IS NULL)
    OR (node_type IN ('article', 'section', 'topic') AND parent_node_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_content_nodes_edition_parent_order
  ON content_nodes (edition_id, parent_node_id, node_order, is_deleted);

CREATE INDEX IF NOT EXISTS idx_content_nodes_edition_type
  ON content_nodes (edition_id, node_type, is_deleted);

CREATE INDEX IF NOT EXISTS idx_content_nodes_delta_sync
  ON content_nodes (edition_id, version_number, updated_at, is_deleted);

-- -----------------------------------------------------------------------------
-- 5. SUPABASE S3 AUDIO ASSETS REGISTRY (1-to-1 Direct File Uploads)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audio_assets (
  id                 TEXT PRIMARY KEY,
  entity_type        audio_entity_type NOT NULL,
  entity_id          TEXT              NOT NULL,
  block_role         audio_block_role  NOT NULL,
  original_filename  VARCHAR(260)      NOT NULL,
  s3_bucket          VARCHAR(140)      NOT NULL DEFAULT 'Constitution Files',
  s3_key             TEXT              NOT NULL DEFAULT '',
  storage_url        TEXT              NOT NULL,
  public_url         TEXT              NOT NULL DEFAULT '',
  mime_type          VARCHAR(64)       NOT NULL DEFAULT 'audio/wav',
  byte_size          BIGINT            NOT NULL DEFAULT 0,
  duration_sec       INTEGER           NOT NULL DEFAULT 0,
  sha256_checksum    VARCHAR(128)      NOT NULL DEFAULT '',
  uploaded_by_uid    VARCHAR(128)      NOT NULL DEFAULT 'cms-admin',
  version_number     INTEGER           NOT NULL DEFAULT 1,
  is_deleted         BOOLEAN           NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ       NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ       NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audio_assets_entity
  ON audio_assets (entity_type, entity_id, is_deleted);

-- -----------------------------------------------------------------------------
-- 6. PER-NODE CONTENT AUDIO METADATA (1-to-1 S3 Audio Bindings)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS content_audio_metadata (
  id                  TEXT PRIMARY KEY,
  content_source      VARCHAR(32)  NOT NULL DEFAULT 'books_structures',
  book_id             TEXT         NOT NULL,
  book_title          VARCHAR(160) NOT NULL,
  edition_id          TEXT         NOT NULL DEFAULT '',
  chapter_id          TEXT         NOT NULL,
  chapter_title       VARCHAR(160) NOT NULL,
  content_node_id     TEXT         NOT NULL,
  content_node_type   VARCHAR(24)  NOT NULL,
  content_node_number VARCHAR(60)  NOT NULL,
  content_node_title  VARCHAR(160) NOT NULL,
  block_role          VARCHAR(24)  NOT NULL,
  language            VARCHAR(12)  NOT NULL DEFAULT 'en',
  narrator            VARCHAR(120) NOT NULL DEFAULT 'Studio Narrator',
  file_name           VARCHAR(200) NOT NULL,
  mime_type           VARCHAR(64)  NOT NULL,
  byte_size           BIGINT       NOT NULL DEFAULT 0,
  duration_sec        INTEGER      NOT NULL DEFAULT 0,
  duration_label      VARCHAR(32)  NOT NULL DEFAULT '00:00',
  audio_url           TEXT         NOT NULL,
  asset_id            TEXT         NOT NULL DEFAULT '',
  sha256_checksum     VARCHAR(128) NOT NULL DEFAULT '',
  status              VARCHAR(24)  NOT NULL DEFAULT 'published',
  uploaded_by_uid     VARCHAR(128) NOT NULL DEFAULT 'cms-admin',
  uploaded_by_email   VARCHAR(180) NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_content_audio_metadata_node
  ON content_audio_metadata (content_node_id, block_role, language);

-- -----------------------------------------------------------------------------
-- 7. CMS & OPERATIONS TABLES (Supabase PostgreSQL)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cms_books (
  id                 TEXT PRIMARY KEY,
  short_title        VARCHAR(120) NOT NULL,
  title              JSONB        NOT NULL DEFAULT '{}'::jsonb,
  subtitle           JSONB        NOT NULL DEFAULT '{}'::jsonb,
  jurisdiction       VARCHAR(140) NOT NULL DEFAULT 'Republic of India',
  year               VARCHAR(32)  NOT NULL DEFAULT '1950',
  category           VARCHAR(32)  NOT NULL DEFAULT 'constitutions',
  cover_tone         VARCHAR(32)  NOT NULL DEFAULT 'cobalt',
  cover_image        TEXT,
  status             VARCHAR(32)  NOT NULL DEFAULT 'published',
  source_attribution TEXT         NOT NULL DEFAULT '',
  rights_license     VARCHAR(160) NOT NULL DEFAULT '',
  chapters           JSONB        NOT NULL DEFAULT '[]'::jsonb,
  created_by_uid     VARCHAR(128) NOT NULL DEFAULT 'seed-admin',
  created_by_email   VARCHAR(180) NOT NULL DEFAULT '',
  reviewed_by_email  VARCHAR(180) NOT NULL DEFAULT '',
  review_notes       TEXT         NOT NULL DEFAULT '',
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audio_tracks (
  id                TEXT PRIMARY KEY,
  book_id           TEXT         NOT NULL,
  book_title        VARCHAR(160) NOT NULL,
  chapter_id        TEXT         NOT NULL,
  chapter_title     VARCHAR(160) NOT NULL,
  language          VARCHAR(12)  NOT NULL DEFAULT 'en',
  narrator          VARCHAR(120) NOT NULL DEFAULT '',
  duration_label    VARCHAR(32)  NOT NULL DEFAULT '00:00',
  audio_url         TEXT         NOT NULL DEFAULT '',
  status            VARCHAR(24)  NOT NULL DEFAULT 'published',
  uploaded_by_uid   VARCHAR(128) NOT NULL DEFAULT 'seed-admin',
  uploaded_by_email VARCHAR(180) NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_roles (
  uid          TEXT PRIMARY KEY,
  email        VARCHAR(180) NOT NULL,
  display_name VARCHAR(120) NOT NULL DEFAULT '',
  role         VARCHAR(24)  NOT NULL DEFAULT 'editor',
  assigned_by  VARCHAR(180) NOT NULL DEFAULT '',
  active       BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_directory (
  uid           TEXT PRIMARY KEY,
  display_name  VARCHAR(120) NOT NULL DEFAULT '',
  email         VARCHAR(180) NOT NULL,
  photo_url     TEXT         NOT NULL DEFAULT '',
  provider      VARCHAR(60)  NOT NULL DEFAULT 'google.com',
  role          VARCHAR(24)  NOT NULL DEFAULT 'user',
  status        VARCHAR(24)  NOT NULL DEFAULT 'active',
  last_login_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS community_posts (
  id                TEXT PRIMARY KEY,
  author_id         VARCHAR(128) NOT NULL,
  author_name       VARCHAR(120) NOT NULL,
  author_handle     VARCHAR(80)  NOT NULL DEFAULT '',
  author_initials   VARCHAR(8)   NOT NULL DEFAULT 'U',
  author_tone       VARCHAR(40)  NOT NULL DEFAULT 'bg-blue-600',
  tag               VARCHAR(60)  NOT NULL DEFAULT 'Constitutional Law',
  content           TEXT         NOT NULL,
  book_id           TEXT         NOT NULL DEFAULT '',
  chapter_id        TEXT         NOT NULL DEFAULT '',
  likes_count       INTEGER      NOT NULL DEFAULT 0,
  moderation_status VARCHAR(24)  NOT NULL DEFAULT 'approved',
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id              TEXT PRIMARY KEY,
  user_id         VARCHAR(128) NOT NULL,
  user_email      VARCHAR(180) NOT NULL DEFAULT '',
  user_name       VARCHAR(120) NOT NULL DEFAULT '',
  category        VARCHAR(24)  NOT NULL DEFAULT 'other',
  subject         VARCHAR(160) NOT NULL,
  description     TEXT         NOT NULL,
  status          VARCHAR(24)  NOT NULL DEFAULT 'open',
  priority        VARCHAR(24)  NOT NULL DEFAULT 'medium',
  assigned_to     VARCHAR(180) NOT NULL DEFAULT '',
  resolution_note TEXT         NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          TEXT PRIMARY KEY,
  actor_uid   VARCHAR(128) NOT NULL,
  actor_email VARCHAR(180) NOT NULL DEFAULT '',
  actor_role  VARCHAR(24)  NOT NULL DEFAULT 'admin',
  action      VARCHAR(80)  NOT NULL,
  target_type VARCHAR(60)  NOT NULL,
  target_id   TEXT         NOT NULL,
  summary     TEXT         NOT NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sources_rights (
  id           TEXT PRIMARY KEY,
  book_id      TEXT         NOT NULL,
  book_title   VARCHAR(160) NOT NULL,
  source_name  VARCHAR(200) NOT NULL,
  license_type VARCHAR(120) NOT NULL,
  jurisdiction VARCHAR(120) NOT NULL,
  citation_url TEXT         NOT NULL DEFAULT '',
  verified     BOOLEAN      NOT NULL DEFAULT FALSE,
  updated_by   VARCHAR(180) NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_settings (
  id                           TEXT PRIMARY KEY,
  require_review_before_publish BOOLEAN     NOT NULL DEFAULT TRUE,
  strict_community_moderation   BOOLEAN     NOT NULL DEFAULT TRUE,
  allow_csv_import              BOOLEAN     NOT NULL DEFAULT TRUE,
  allow_json_import             BOOLEAN     NOT NULL DEFAULT TRUE,
  allow_excel_import            BOOLEAN     NOT NULL DEFAULT TRUE,
  default_language              VARCHAR(12) NOT NULL DEFAULT 'en',
  updated_by                    VARCHAR(180) NOT NULL DEFAULT '',
  updated_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 8. READER PRIVATE SYNC TABLES (Supabase PostgreSQL)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_profiles (
  uid                    TEXT PRIMARY KEY,
  display_name           VARCHAR(120) NOT NULL DEFAULT '',
  email                  VARCHAR(180) NOT NULL DEFAULT '',
  photo_url              TEXT         NOT NULL DEFAULT '',
  preferred_language     VARCHAR(12)  NOT NULL DEFAULT 'en',
  streak_days            INTEGER      NOT NULL DEFAULT 1,
  audio_minutes          INTEGER      NOT NULL DEFAULT 0,
  started_plan_ids       JSONB        NOT NULL DEFAULT '[]'::jsonb,
  completed_plan_day_ids JSONB        NOT NULL DEFAULT '[]'::jsonb,
  read_chapter_ids       JSONB        NOT NULL DEFAULT '[]'::jsonb,
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_notes (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT         NOT NULL,
  clause_key  VARCHAR(160) NOT NULL,
  book_id     VARCHAR(128) NOT NULL,
  chapter_id  VARCHAR(128) NOT NULL,
  clause_id   VARCHAR(128) NOT NULL,
  content     TEXT         NOT NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_notes_owner
  ON user_notes (owner_id, clause_key);

CREATE TABLE IF NOT EXISTS user_annotations (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT         NOT NULL,
  clause_key  VARCHAR(160) NOT NULL,
  book_id     VARCHAR(128) NOT NULL,
  chapter_id  VARCHAR(128) NOT NULL,
  clause_id   VARCHAR(128) NOT NULL,
  kind        VARCHAR(24)  NOT NULL,
  color       VARCHAR(24)  NOT NULL DEFAULT 'none',
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_annotations_owner
  ON user_annotations (owner_id, kind);

CREATE TABLE IF NOT EXISTS user_custom_books (
  id               TEXT PRIMARY KEY,
  owner_id         TEXT         NOT NULL,
  short_title      VARCHAR(120) NOT NULL,
  title_en         VARCHAR(200) NOT NULL,
  jurisdiction     VARCHAR(140) NOT NULL DEFAULT 'Republic of India',
  year             VARCHAR(32)  NOT NULL DEFAULT '2026',
  category         VARCHAR(32)  NOT NULL DEFAULT 'custom',
  chapter_title_en VARCHAR(200) NOT NULL,
  clause_number    VARCHAR(80)  NOT NULL,
  principle_en     VARCHAR(160) NOT NULL DEFAULT '',
  clause_text_en   TEXT         NOT NULL,
  explanation_en   TEXT         NOT NULL,
  clause_text_te   TEXT         NOT NULL DEFAULT '',
  explanation_te   TEXT         NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_custom_books_owner
  ON user_custom_books (owner_id);

-- -----------------------------------------------------------------------------
-- 9. ROW LEVEL SECURITY (Public read for published catalog; server service_role writes)
-- -----------------------------------------------------------------------------
ALTER TABLE master_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE book_editions ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE audio_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_audio_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE audio_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_directory ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sources_rights ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_annotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_custom_books ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_master_books" ON master_books;
CREATE POLICY "public_read_master_books" ON master_books
  FOR SELECT USING (is_deleted = FALSE);

DROP POLICY IF EXISTS "public_read_book_editions" ON book_editions;
CREATE POLICY "public_read_book_editions" ON book_editions
  FOR SELECT USING (is_deleted = FALSE AND status = 'published');

DROP POLICY IF EXISTS "public_read_content_nodes" ON content_nodes;
CREATE POLICY "public_read_content_nodes" ON content_nodes
  FOR SELECT USING (is_deleted = FALSE);

DROP POLICY IF EXISTS "public_read_audio_assets" ON audio_assets;
CREATE POLICY "public_read_audio_assets" ON audio_assets
  FOR SELECT USING (is_deleted = FALSE);

DROP POLICY IF EXISTS "public_read_content_audio_metadata" ON content_audio_metadata;
CREATE POLICY "public_read_content_audio_metadata" ON content_audio_metadata
  FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "public_read_cms_books" ON cms_books;
CREATE POLICY "public_read_cms_books" ON cms_books
  FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "public_read_community_posts" ON community_posts;
CREATE POLICY "public_read_community_posts" ON community_posts
  FOR SELECT USING (moderation_status = 'approved');

-- -----------------------------------------------------------------------------
-- 10. DAILY CONSTITUTION SPOTLIGHT, SCROLLABLE FRAMES & CMS NOTIFICATIONS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS daily_spotlights (
  id                   TEXT PRIMARY KEY,
  spotlight_date       DATE               NOT NULL,
  title                VARCHAR(240)       NOT NULL,
  subtitle             VARCHAR(400)       NOT NULL DEFAULT '',
  article_number       VARCHAR(80)        NOT NULL DEFAULT '',
  book_id              TEXT               NOT NULL DEFAULT 'constitution-india',
  chapter_id           TEXT               NOT NULL DEFAULT 'ind-preamble-rights',
  clause_id            TEXT               NOT NULL DEFAULT 'ind-art-21',
  cover_image_url      TEXT,
  status               publication_status NOT NULL DEFAULT 'published',
  auto_render_daily    BOOLEAN            NOT NULL DEFAULT TRUE,
  notify_time_midnight BOOLEAN            NOT NULL DEFAULT TRUE,
  notify_time_morning  BOOLEAN            NOT NULL DEFAULT TRUE,
  version_number       INTEGER            NOT NULL DEFAULT 1,
  is_deleted           BOOLEAN            NOT NULL DEFAULT FALSE,
  created_by_email     VARCHAR(180)       NOT NULL DEFAULT '',
  created_at           TIMESTAMPTZ        NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ        NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_daily_spotlights_date_status
  ON daily_spotlights (spotlight_date DESC, status, is_deleted);

CREATE TABLE IF NOT EXISTS spotlight_frames (
  id              TEXT PRIMARY KEY,
  spotlight_id    TEXT         NOT NULL REFERENCES daily_spotlights(id) ON DELETE CASCADE,
  frame_order     INTEGER      NOT NULL DEFAULT 1,
  frame_type      VARCHAR(32)  NOT NULL,
  kicker          VARCHAR(140) NOT NULL DEFAULT '',
  title           VARCHAR(240) NOT NULL,
  body_text       TEXT         NOT NULL DEFAULT '',
  action_do_now   TEXT         NOT NULL DEFAULT '',
  action_can_do   TEXT         NOT NULL DEFAULT '',
  action_will_do  TEXT         NOT NULL DEFAULT '',
  current_context TEXT         NOT NULL DEFAULT '',
  media_url       TEXT,
  media_mime_type VARCHAR(64)  NOT NULL DEFAULT '',
  audio_url       TEXT,
  duration_sec    INTEGER      NOT NULL DEFAULT 0,
  version_number  INTEGER      NOT NULL DEFAULT 1,
  is_deleted      BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_spotlight_frames_order
  ON spotlight_frames (spotlight_id, frame_order, is_deleted);

CREATE TABLE IF NOT EXISTS cms_notifications (
  id                TEXT PRIMARY KEY,
  notification_type VARCHAR(48)  NOT NULL DEFAULT 'spotlight_midnight',
  title             VARCHAR(200) NOT NULL,
  message           TEXT         NOT NULL,
  scheduled_slot    VARCHAR(16)  NOT NULL DEFAULT '00:00',
  trigger_date      DATE         NOT NULL,
  target_section    VARCHAR(48)  NOT NULL DEFAULT 'daily-spotlight',
  spotlight_id      TEXT         NOT NULL DEFAULT '',
  is_read           BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cms_notifications_date_read
  ON cms_notifications (trigger_date DESC, is_read, created_at DESC);

ALTER TABLE daily_spotlights ENABLE ROW LEVEL SECURITY;
ALTER TABLE spotlight_frames ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_daily_spotlights" ON daily_spotlights;
CREATE POLICY "public_read_daily_spotlights" ON daily_spotlights
  FOR SELECT USING (is_deleted = FALSE AND status = 'published');

DROP POLICY IF EXISTS "public_read_spotlight_frames" ON spotlight_frames;
CREATE POLICY "public_read_spotlight_frames" ON spotlight_frames
  FOR SELECT USING (
    is_deleted = FALSE
    AND EXISTS (
      SELECT 1 FROM daily_spotlights ds
      WHERE ds.id = spotlight_frames.spotlight_id
        AND ds.is_deleted = FALSE
        AND ds.status = 'published'
    )
  );

-- -----------------------------------------------------------------------------
-- 11. DYNAMIC PLANS, 2-LEVEL CATEGORIES, VIDEO COMMENTARY & USER PROGRESS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS plan_categories (
  id              TEXT PRIMARY KEY,
  parent_id       TEXT         REFERENCES plan_categories(id) ON DELETE CASCADE,
  name            VARCHAR(120) NOT NULL,
  slug            VARCHAR(140) NOT NULL,
  description     TEXT         NOT NULL DEFAULT '',
  color_token     VARCHAR(32)  NOT NULL DEFAULT 'cobalt',
  icon_name       VARCHAR(48)  NOT NULL DEFAULT 'book',
  cover_image_url TEXT,
  display_order   INTEGER      NOT NULL DEFAULT 1,
  is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
  version_number  INTEGER      NOT NULL DEFAULT 1,
  is_deleted      BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plan_categories_parent_order
  ON plan_categories (parent_id, display_order, is_active, is_deleted);

CREATE TABLE IF NOT EXISTS plans (
  id                TEXT PRIMARY KEY,
  slug              VARCHAR(160) NOT NULL UNIQUE,
  title             VARCHAR(240) NOT NULL,
  subtitle          VARCHAR(400) NOT NULL DEFAULT '',
  description       TEXT         NOT NULL DEFAULT '',
  category_ids      JSONB        NOT NULL DEFAULT '[]'::jsonb,
  sub_category_ids  JSONB        NOT NULL DEFAULT '[]'::jsonb,
  duration_days     INTEGER      NOT NULL DEFAULT 1,
  cover_image_url   TEXT,
  intro_video_url   TEXT,
  has_video         BOOLEAN      NOT NULL DEFAULT FALSE,
  has_audio         BOOLEAN      NOT NULL DEFAULT FALSE,
  author_name       VARCHAR(160) NOT NULL DEFAULT '',
  author_role       VARCHAR(160) NOT NULL DEFAULT '',
  author_bio        TEXT         NOT NULL DEFAULT '',
  featured_rank     INTEGER      NOT NULL DEFAULT 0,
  completion_count  INTEGER      NOT NULL DEFAULT 0,
  status            VARCHAR(32)  NOT NULL DEFAULT 'published',
  review_notes      TEXT         NOT NULL DEFAULT '',
  reviewed_by_email VARCHAR(180) NOT NULL DEFAULT '',
  created_by_uid    VARCHAR(128) NOT NULL DEFAULT 'seed-admin',
  created_by_email  VARCHAR(180) NOT NULL DEFAULT '',
  version_number    INTEGER      NOT NULL DEFAULT 1,
  is_deleted        BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plans_status_featured
  ON plans (status, featured_rank, is_deleted);

CREATE TABLE IF NOT EXISTS plan_days (
  id                    TEXT PRIMARY KEY,
  plan_id               TEXT         NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  day_number            INTEGER      NOT NULL,
  title                 VARCHAR(240) NOT NULL,
  subtitle              VARCHAR(400) NOT NULL DEFAULT '',
  commentary_text       TEXT         NOT NULL DEFAULT '',
  explanation_video_url TEXT,
  video_duration_sec    INTEGER      NOT NULL DEFAULT 0,
  audio_url             TEXT,
  author_note           TEXT         NOT NULL DEFAULT '',
  estimated_minutes     INTEGER      NOT NULL DEFAULT 5,
  version_number        INTEGER      NOT NULL DEFAULT 1,
  is_deleted            BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plan_days_plan_number
  ON plan_days (plan_id, day_number, is_deleted);

CREATE TABLE IF NOT EXISTS plan_day_items (
  id               TEXT PRIMARY KEY,
  plan_day_id      TEXT         NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
  plan_id          TEXT         NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  item_order       INTEGER      NOT NULL DEFAULT 1,
  item_type        VARCHAR(32)  NOT NULL DEFAULT 'constitution_article',
  title            VARCHAR(240) NOT NULL,
  subtitle         VARCHAR(320) NOT NULL DEFAULT '',
  book_id          TEXT         NOT NULL DEFAULT '',
  chapter_id       TEXT         NOT NULL DEFAULT '',
  clause_id        TEXT         NOT NULL DEFAULT '',
  article_ref      VARCHAR(120) NOT NULL DEFAULT '',
  case_name        VARCHAR(240) NOT NULL DEFAULT '',
  legal_sections   VARCHAR(240) NOT NULL DEFAULT '',
  previous_context TEXT         NOT NULL DEFAULT '',
  legal_issues     TEXT         NOT NULL DEFAULT '',
  resolution       TEXT         NOT NULL DEFAULT '',
  reading_text     TEXT         NOT NULL DEFAULT '',
  video_url        TEXT,
  audio_url        TEXT,
  duration_minutes INTEGER      NOT NULL DEFAULT 3,
  is_deleted       BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plan_day_items_day_order
  ON plan_day_items (plan_day_id, item_order, is_deleted);

CREATE TABLE IF NOT EXISTS user_plan_subscriptions (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT         NOT NULL,
  plan_id            TEXT         NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  study_mode         VARCHAR(16)  NOT NULL DEFAULT 'solo',
  visible_to_friends BOOLEAN      NOT NULL DEFAULT FALSE,
  is_saved           BOOLEAN      NOT NULL DEFAULT FALSE,
  status             VARCHAR(24)  NOT NULL DEFAULT 'active',
  started_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  completed_at       TIMESTAMPTZ,
  rating             INTEGER,
  review_text        TEXT         NOT NULL DEFAULT '',
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_plan_subscription UNIQUE (user_id, plan_id)
);

CREATE INDEX IF NOT EXISTS idx_user_plan_subscriptions_user
  ON user_plan_subscriptions (user_id, status);

CREATE TABLE IF NOT EXISTS user_plan_progress (
  id               TEXT PRIMARY KEY,
  user_id          TEXT        NOT NULL,
  plan_id          TEXT        NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  plan_day_id      TEXT        NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
  plan_day_item_id TEXT        NOT NULL,
  is_completed     BOOLEAN     NOT NULL DEFAULT TRUE,
  completed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_plan_item_progress UNIQUE (user_id, plan_day_id, plan_day_item_id)
);

CREATE INDEX IF NOT EXISTS idx_user_plan_progress_user_plan
  ON user_plan_progress (user_id, plan_id);

ALTER TABLE plan_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_day_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_plan_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_plan_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_plan_categories" ON plan_categories;
CREATE POLICY "public_read_plan_categories" ON plan_categories
  FOR SELECT USING (is_deleted = FALSE AND is_active = TRUE);

DROP POLICY IF EXISTS "public_read_plans" ON plans;
CREATE POLICY "public_read_plans" ON plans
  FOR SELECT USING (is_deleted = FALSE AND status = 'published');

DROP POLICY IF EXISTS "public_read_plan_days" ON plan_days;
CREATE POLICY "public_read_plan_days" ON plan_days
  FOR SELECT USING (
    is_deleted = FALSE
    AND EXISTS (
      SELECT 1 FROM plans p
      WHERE p.id = plan_days.plan_id
        AND p.is_deleted = FALSE
        AND p.status = 'published'
    )
  );

DROP POLICY IF EXISTS "public_read_plan_day_items" ON plan_day_items;
CREATE POLICY "public_read_plan_day_items" ON plan_day_items
  FOR SELECT USING (
    is_deleted = FALSE
    AND EXISTS (
      SELECT 1 FROM plans p
      WHERE p.id = plan_day_items.plan_id
        AND p.is_deleted = FALSE
        AND p.status = 'published'
    )
  );

