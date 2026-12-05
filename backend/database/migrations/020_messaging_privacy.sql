-- Privacy controls for direct messages and calls; existing accounts default to everyone.
ALTER TABLE user_privacy_settings
  ADD COLUMN IF NOT EXISTS direct_message_visibility varchar(16) NOT NULL DEFAULT 'everyone'
    CHECK (direct_message_visibility IN ('everyone','friends_only','nobody')),
  ADD COLUMN IF NOT EXISTS call_visibility varchar(16) NOT NULL DEFAULT 'everyone'
    CHECK (call_visibility IN ('everyone','friends_only','nobody')),
  ADD COLUMN IF NOT EXISTS online_status_visibility varchar(16) NOT NULL DEFAULT 'everyone'
    CHECK (online_status_visibility IN ('everyone','friends_only','nobody')),
  ADD COLUMN IF NOT EXISTS instagram_visibility varchar(16) NOT NULL DEFAULT 'everyone'
    CHECK (instagram_visibility IN ('everyone','friends_only','nobody')),
  ADD COLUMN IF NOT EXISTS story_viewer_list_visibility varchar(16) NOT NULL DEFAULT 'everyone'
    CHECK (story_viewer_list_visibility IN ('everyone','friends_only','nobody'));

COMMENT ON COLUMN user_privacy_settings.direct_message_visibility IS
  'Controls who may start or continue a direct conversation with this user; defaults to everyone.';
COMMENT ON COLUMN user_privacy_settings.call_visibility IS
  'Controls who may initiate calls with this user; defaults to everyone. Enforced when call signaling is implemented.';

COMMENT ON COLUMN user_privacy_settings.online_status_visibility IS
  'Controls who may see the account online status; defaults to everyone.';
COMMENT ON COLUMN user_privacy_settings.instagram_visibility IS
  'Controls who may see the optional Instagram handle; defaults to everyone.';
COMMENT ON COLUMN user_privacy_settings.story_viewer_list_visibility IS
  'Controls who may see the story viewer list; defaults to everyone. Enforced when Stories APIs are implemented.';
