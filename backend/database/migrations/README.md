# Database migrations

Migrations are ordered SQL files named NNN_description.sql. The backend migration runner executes each file in its own transaction and records it in schema_migrations. Migration files must not contain their own BEGIN/COMMIT statements.

Run locally against a disposable database first:

```sh
cd backend
npm run migrate
```

Production migration execution requires a reviewed change, backup and explicit owner approval.

## Chat attachment retention

- `015_chat_media_retention.sql` adds server-time expiry rules: direct attachments expire 24 hours after the first complete, server-confirmed recipient content delivery; group attachments expire 6 hours after message creation.
- `016_chat_attachment_deletion_queue.sql` adds retry state for physical, version-pinned object deletion.
- The messaging worker is dormant unless database and private object-storage configuration are present. It never issues an unversioned delete.
- The direct-chat timer must be recorded through `record_chat_attachment_delivery` only after the API confirms a complete response stream and matching delivered-byte count. A client acknowledgement or presigned URL issuance is not sufficient.
- Configure `CHAT_MEDIA_CLEANUP_INTERVAL_MS` (5,000–300,000; default 30,000) to tune cleanup polling.
- Expiry blocks access at the API boundary as soon as `expires_at` is reached; `expired_at` is recorded only after object deletion succeeds.

## Friendships and privacy

- `017_friendships_privacy.sql` adds in-app friendship requests, directional blocks and friend-request visibility.
- `018_friend_request_visibility_length.sql` widens the visibility column to `varchar(32)` so it can store `friends_of_friends` without truncation.
- New accounts and accounts without a settings row use `everyone` as the friend-request visibility default.
- Only accepted, non-blocked relationships qualify as mutual friends for future Stories access.
- Applying migrations to a live database requires the normal reviewed migration, backup and explicit owner approval.

- `019_user_profile_fields.sql` — نام، نام خانوادگی، جنسیت و آیدی اختیاری اینستاگرام؛ شاخص یکتایی case-insensitive برای آیدی اینستاگرام.
- `020_stories_foundation.sql` — جداول افزایشی استوری، upload intent یک‌بارمصرف، بازدید یکتا و صف حذف نسخه‌محور؛ فقط schema است و به‌تنهایی API یا worker را فعال نمی‌کند.
