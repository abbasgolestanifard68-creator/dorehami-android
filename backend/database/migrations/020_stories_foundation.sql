-- Additive, versioned schema for image-only Stories.
-- This migration is reviewed in source control only; it is not applied to any live database.

CREATE TABLE IF NOT EXISTS stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status varchar(20) NOT NULL DEFAULT 'upload_pending'
    CHECK (status IN ('upload_pending','pending_scan','scanning','published','rejected','expired','deleted')),
  object_key varchar(512) NOT NULL UNIQUE,
  object_version_id varchar(512),
  media_type varchar(32) NOT NULL
    CHECK (media_type IN ('image/jpeg','image/png','image/webp')),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  expires_at timestamptz,
  deleted_at timestamptz,
  UNIQUE (id, owner_user_id),
  CHECK (
    status <> 'published'
    OR (
      object_version_id IS NOT NULL
      AND published_at IS NOT NULL
      AND expires_at = published_at + interval '24 hours'
    )
  ),
  CHECK (
    expires_at IS NULL
    OR (published_at IS NOT NULL AND expires_at = published_at + interval '24 hours')
  )
);

CREATE INDEX IF NOT EXISTS idx_stories_owner_status_created
  ON stories (owner_user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stories_published_expiry_owner
  ON stories (expires_at, owner_user_id, published_at DESC)
  WHERE status = 'published';

CREATE TABLE IF NOT EXISTS story_upload_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL UNIQUE,
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  object_key varchar(512) NOT NULL UNIQUE,
  expected_media_type varchar(32) NOT NULL
    CHECK (expected_media_type IN ('image/jpeg','image/png','image/webp')),
  expected_size_bytes bigint NOT NULL
    CHECK (expected_size_bytes > 0 AND expected_size_bytes <= 10485760),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CONSTRAINT fk_story_upload_intent_owner_story
    FOREIGN KEY (story_id, owner_user_id)
    REFERENCES stories(id, owner_user_id) ON DELETE RESTRICT,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '5 minutes')
);

CREATE INDEX IF NOT EXISTS idx_story_upload_intents_expiry
  ON story_upload_intents (expires_at)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS story_views (
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE RESTRICT,
  viewer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, viewer_user_id)
);

CREATE INDEX IF NOT EXISTS idx_story_views_viewer_recent
  ON story_views (viewer_user_id, viewed_at DESC);

CREATE TABLE IF NOT EXISTS story_cleanup_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL UNIQUE REFERENCES stories(id) ON DELETE RESTRICT,
  object_key varchar(512) NOT NULL,
  object_version_id varchar(512) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','completed','dead')),
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  last_error_code varchar(80),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (object_key, object_version_id),
  CHECK (
    (status = 'completed' AND deleted_at IS NOT NULL)
    OR (status <> 'completed' AND deleted_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_story_cleanup_due
  ON story_cleanup_queue (next_retry_at, created_at)
  WHERE status IN ('pending','processing');

COMMENT ON TABLE stories IS
  'Private image-only Stories. API reads must enforce expiry and current mutual-friend/block authorization.';
COMMENT ON TABLE story_upload_intents IS
  'Owner-bound, single-use, short-lived upload authorization. Never accept client-selected object keys.';
COMMENT ON TABLE story_views IS
  'Unique authorized story viewers; insert only after server-side access authorization.';
COMMENT ON TABLE story_cleanup_queue IS
  'Retryable exact-version object deletion. Complete only after storage provider confirms deletion.';
