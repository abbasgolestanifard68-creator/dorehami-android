-- The friends_of_friends policy is longer than the original varchar(16) column.
-- Widen the column additively; retain the existing CHECK constraint and data.
ALTER TABLE user_privacy_settings
  ALTER COLUMN friend_request_visibility TYPE varchar(32);
