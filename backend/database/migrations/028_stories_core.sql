-- Stories core schema. Additive only; deployment remains owner-controlled.
-- Initial release is image-only. Publication requires a clean scan and exact object version.
CREATE TABLE IF NOT EXISTS stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status varchar(20) NOT NULL DEFAULT 'upload_pending'
    CHECK (status IN ('upload_pending','pending_scan','scanning','published','rejected','expired','deleted')),
  object_key varchar(512) NOT NULL UNIQUE,
  object_version_id varchar(512),
  media_type varchar(32) NOT NULL CHECK (media_type IN ('image/jpeg','image/png','image/webp')),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  checksum_sha256 char(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  expires_at timestamptz,
  deleted_at timestamptz,
  UNIQUE (id, owner_user_id, object_key),
  UNIQUE (id, object_key, object_version_id),
  CHECK (checksum_sha256 IS NULL OR checksum_sha256 ~ '^[a-f0-9]{64} 'published' OR (object_version_id IS NOT NULL AND published_at IS NOT NULL AND expires_at IS NOT NULL AND expires_at = published_at + interval '24 hours'))
);
CREATE INDEX IF NOT EXISTS idx_stories_owner_status_created ON stories (owner_user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stories_feed_owner_expiry ON stories (owner_user_id, published_at DESC, id DESC) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS idx_stories_expiry ON stories (expires_at) WHERE status = 'published';

CREATE TABLE IF NOT EXISTS story_upload_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL UNIQUE,
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  expected_media_type varchar(32) NOT NULL CHECK (expected_media_type IN ('image/jpeg','image/png','image/webp')),
  expected_size_bytes bigint NOT NULL CHECK (expected_size_bytes > 0 AND expected_size_bytes <= 10485760),
  object_key varchar(512) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '5 minutes'),
  FOREIGN KEY (story_id, owner_user_id, object_key) REFERENCES stories(id, owner_user_id, object_key) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_story_upload_intents_expiry ON story_upload_intents (expires_at) WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS story_views (
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE RESTRICT,
  viewer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, viewer_user_id)
);
CREATE INDEX IF NOT EXISTS idx_story_views_viewer_time ON story_views (viewer_user_id, viewed_at DESC);

CREATE TABLE IF NOT EXISTS story_cleanup_queue (
  id bigserial PRIMARY KEY,
  story_id uuid NOT NULL UNIQUE REFERENCES stories(id) ON DELETE RESTRICT,
  object_key varchar(512) NOT NULL,
  object_version_id varchar(512) NOT NULL,
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  last_error_code varchar(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  FOREIGN KEY (story_id, object_key, object_version_id) REFERENCES stories(id, object_key, object_version_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_story_cleanup_due ON story_cleanup_queue (next_retry_at, id) WHERE deleted_at IS NULL;
COMMENT ON TABLE stories IS 'Image-only ephemeral stories. Reads must re-check expiry, account status, mutual friendship and either-direction blocks.';
COMMENT ON TABLE story_upload_intents IS 'Owner-bound single-use upload grants; server-generated object keys; maximum five-minute lifetime.';
COMMENT ON TABLE story_views IS 'Unique authorized story views; insert only after authorization; viewer identities are owner-only.';
COMMENT ON TABLE story_cleanup_queue IS 'Retryable exact object-version deletion queue; never delete by key alone.';
),
  CHECK (published_at IS NULL OR published_at >= created_at),
  CHECK (status <> 'published' OR (object_version_id IS NOT NULL AND published_at IS NOT NULL AND expires_at IS NOT NULL AND expires_at = published_at + interval '24 hours'))
);
CREATE INDEX IF NOT EXISTS idx_stories_owner_status_created ON stories (owner_user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stories_feed_owner_expiry ON stories (owner_user_id, published_at DESC, id DESC) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS idx_stories_expiry ON stories (expires_at) WHERE status = 'published';

CREATE TABLE IF NOT EXISTS story_upload_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL UNIQUE,
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  expected_media_type varchar(32) NOT NULL CHECK (expected_media_type IN ('image/jpeg','image/png','image/webp')),
  expected_size_bytes bigint NOT NULL CHECK (expected_size_bytes > 0 AND expected_size_bytes <= 10485760),
  object_key varchar(512) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '5 minutes'),
  FOREIGN KEY (story_id, owner_user_id, object_key) REFERENCES stories(id, owner_user_id, object_key) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_story_upload_intents_expiry ON story_upload_intents (expires_at) WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS story_views (
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE RESTRICT,
  viewer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, viewer_user_id)
);
CREATE INDEX IF NOT EXISTS idx_story_views_viewer_time ON story_views (viewer_user_id, viewed_at DESC);

CREATE TABLE IF NOT EXISTS story_cleanup_queue (
  id bigserial PRIMARY KEY,
  story_id uuid NOT NULL UNIQUE REFERENCES stories(id) ON DELETE RESTRICT,
  object_key varchar(512) NOT NULL,
  object_version_id varchar(512) NOT NULL,
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  last_error_code varchar(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_story_cleanup_due ON story_cleanup_queue (next_retry_at, id) WHERE deleted_at IS NULL;
COMMENT ON TABLE stories IS 'Image-only ephemeral stories. Reads must re-check expiry, account status, mutual friendship and either-direction blocks.';
COMMENT ON TABLE story_upload_intents IS 'Owner-bound single-use upload grants; server-generated object keys; maximum five-minute lifetime.';
COMMENT ON TABLE story_views IS 'Unique authorized story views; insert only after authorization; viewer identities are owner-only.';
COMMENT ON TABLE story_cleanup_queue IS 'Retryable exact object-version deletion queue; never delete by key alone.';
