# Database migrations

Migrations are ordered SQL files named NNN_description.sql. The backend migration runner executes each file in its own transaction and records it in schema_migrations. Migration files must not contain their own BEGIN/COMMIT statements.

Run locally against a disposable database first:

```sh
cd backend
npm run migrate
```

Production migration execution requires a reviewed change, backup and explicit owner approval.

## Current migration inventory and retention decisions

- Migrations currently present in `main`: `001`–`008` and `017`–`019`.
- Migration files `009`–`016` are not present in the current main branch. Older notes referring to `015_chat_media_retention.sql` or `016_chat_attachment_deletion_queue.sql` are historical planning text, not executable migrations in main.
- **Approved group-content policy:** group content is retained for 24 hours from server-recorded send/creation time. The policy is a product decision; a backend schema, API enforcement and cleanup worker have not yet been implemented in main.
- Direct-message media retention and report-evidence retention are separate policies and must not be inferred from the group rule. No deletion/retention worker should be enabled until its corresponding policy and implementation are reviewed.
- The current backend main has no conversation, media-upload, object-storage, malware-scanning or cleanup-worker module. Do not describe those systems as implemented or operational.

## Friendships and privacy

- `017_friendships_privacy.sql` adds in-app friendship requests, directional blocks and friend-request visibility.
- `018_friend_request_visibility_length.sql` widens the visibility column to `varchar(32)` so it can store `friends_of_friends` without truncation.
- New accounts and accounts without a settings row use `everyone` as the friend-request visibility default.
- Only accepted, non-blocked relationships qualify as mutual friends for future Stories access.
- Applying migrations to a live database requires the normal reviewed migration, backup and explicit owner approval.

- `019_user_profile_fields.sql` — نام، نام خانوادگی، جنسیت و آیدی اختیاری اینستاگرام؛ شاخص یکتایی case-insensitive برای آیدی اینستاگرام.
