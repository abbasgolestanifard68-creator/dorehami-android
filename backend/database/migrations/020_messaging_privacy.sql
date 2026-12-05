-- Privacy controls for direct messages and calls; existing accounts default to everyone.
ALTER TABLE user_privacy_settings
  ADD COLUMN IF NOT EXISTS direct_message_visibility varchar(16) NOT NULL DEFAULT 'everyone'
    CHECK (direct_message_visibility IN ('everyone','friends_only','nobody')),
  ADD COLUMN IF NOT EXISTS call_visibility varchar(16) NOT NULL DEFAULT 'everyone'
    CHECK (call_visibility IN ('everyone','friends_only','nobody'));

COMMENT ON COLUMN user_privacy_settings.direct_message_visibility IS
  'Controls who may start or continue a direct conversation with this user; defaults to everyone.';
COMMENT ON COLUMN user_privacy_settings.call_visibility IS
  'Controls who may initiate calls with this user; defaults to everyone. Enforced when call signaling is implemented.';
