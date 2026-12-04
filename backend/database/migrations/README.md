# Database migrations

Migrations are ordered SQL files named NNN_description.sql. The backend migration runner executes each file in its own transaction and records it in schema_migrations. Migration files must not contain their own BEGIN/COMMIT statements.

Run locally against a disposable database first:
cd backend
npm run migrate

Production migration execution requires a reviewed change, backup and explicit owner approval.
\n## Chat attachment retention\n\n- `015_chat_media_retention.sql` adds server-time expiry rules: direct attachments expire 24 hours after the first recipient view; group attachments expire 6 hours after message creation.\n- `016_chat_attachment_deletion_queue.sql` adds retry state for physical, version-pinned object deletion.\n- The messaging worker is dormant unless database and private object-storage configuration are present. It never issues an unversioned delete. The direct-chat timer is recorded by `record_chat_attachment_delivery` only after the API confirms a complete response stream and matching delivered-byte count.\n- Configure `CHAT_MEDIA_CLEANUP_INTERVAL_MS` (5,000–300,000; default 30,000) to tune cleanup polling.\n- Expiry blocks access at the API boundary as soon as `expires_at` is reached; `expired_at` is recorded only after object deletion succeeds.\n