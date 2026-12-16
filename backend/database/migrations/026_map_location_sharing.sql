-- Foreground-only, consent-based map location sharing.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS user_map_location_consents (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  consent_version varchar(16) NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK (revoked_at IS NULL OR revoked_at >= granted_at)
);

CREATE TABLE IF NOT EXISTS user_locations (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  location geography(Point, 4326) NOT NULL,
  accuracy_m numeric(8,2) NOT NULL CHECK (accuracy_m >= 0 AND accuracy_m <= 1000),
  observed_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > updated_at)
);

CREATE INDEX IF NOT EXISTS idx_user_locations_geography
  ON user_locations USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_user_locations_expiry
  ON user_locations (expires_at);

COMMENT ON TABLE user_map_location_consents IS 'Explicit user opt-in for map presence. Revocation is retained as an audit record.';
COMMENT ON TABLE user_locations IS 'Ephemeral foreground location; server expires presence after 120 seconds without a fresh foreground update.';
COMMENT ON COLUMN user_locations.location IS 'Exact coordinates are private server-side only; nearby APIs return 250m snapped coordinates.';
