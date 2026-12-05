-- Mutual in-app friendships and privacy defaults. Additive only; no live migration is run by this change.
CREATE TABLE IF NOT EXISTS user_privacy_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  friend_request_visibility varchar(16) NOT NULL DEFAULT 'everyone'
    CHECK (friend_request_visibility IN ('everyone','friends_of_friends','nobody')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  blocked_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_user_id, blocked_user_id),
  CHECK (blocker_user_id <> blocked_user_id)
);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks(blocked_user_id, blocker_user_id);

CREATE TABLE IF NOT EXISTS friendship_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  addressee_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','rejected','canceled','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  CHECK (requester_user_id <> addressee_user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_friendship_pair_active
  ON friendship_requests (LEAST(requester_user_id, addressee_user_id), GREATEST(requester_user_id, addressee_user_id))
  WHERE status IN ('pending','accepted');
CREATE INDEX IF NOT EXISTS idx_friendship_incoming_pending
  ON friendship_requests (addressee_user_id, created_at DESC) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_friendship_outgoing_pending
  ON friendship_requests (requester_user_id, created_at DESC) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_friendship_accepted_requester
  ON friendship_requests (requester_user_id, accepted_at DESC) WHERE status = 'accepted';
CREATE INDEX IF NOT EXISTS idx_friendship_accepted_addressee
  ON friendship_requests (addressee_user_id, accepted_at DESC) WHERE status = 'accepted';

COMMENT ON TABLE friendship_requests IS 'One active pending or accepted relationship per unordered user pair. Stories must use accepted rows only and recheck blocks at read time.';
COMMENT ON TABLE user_blocks IS 'Directional user blocks. Either direction suppresses friend discovery and story visibility.';
COMMENT ON TABLE user_privacy_settings IS 'Friend request visibility defaults to everyone for existing and new users.';
