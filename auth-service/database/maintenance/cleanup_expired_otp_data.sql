-- Execute from a controlled maintenance job, not on every API request.
-- OTP challenge hashes are short-lived security artifacts; retain only what operations require.
BEGIN;

DELETE FROM otp_challenges
WHERE expires_at < now() - interval '24 hours'
   OR consumed_at < now() - interval '24 hours'
   OR invalidated_at < now() - interval '24 hours';

DELETE FROM otp_onboarding_grants
WHERE expires_at < now() - interval '24 hours'
   OR consumed_at < now() - interval '24 hours';

DELETE FROM otp_rate_limits
WHERE window_started_at < now() - interval '48 hours';

COMMIT;
