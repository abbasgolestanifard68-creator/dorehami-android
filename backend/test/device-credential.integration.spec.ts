import { after, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../src/modules/database/database.service";
import { SessionService } from "../src/modules/auth/session.service";
import { DeviceCredentialService } from "../src/modules/auth/device-credential.service";

const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 5 }) : null;
const database = databaseUrl
  ? new DatabaseService({ get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined } as ConfigService)
  : null;
const sessions = database ? new SessionService(database) : null;
const credentials = database ? new DeviceCredentialService(database) : null;

after(async () => {
  await pool?.end();
  await database?.onModuleDestroy();
});

async function withUser(work: (id: string, phone: string) => Promise<void>): Promise<void> {
  assert.ok(pool);
  const id = randomUUID();
  const phone = "+989" + String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, "0");
  await pool.query(
    "INSERT INTO users (id, phone_e164, phone_verified_at, age_verified_at, age_policy_version) VALUES ($1, $2, now(), now(), 'test-v1')",
    [id, phone],
  );
  try { await work(id, phone); } finally { await pool.query("DELETE FROM users WHERE id = $1", [id]); }
}

test("device public-key registration requires a session-bound one-time P-256 proof", { skip: !credentials || !sessions }, async () => {
  await withUser(async (userId, phone) => {
    const installationId = "installation-device-test";
    const session = await sessions!.create(userId, installationId);
    assert.equal(session.status, "created");
    if (session.status !== "created") return;
    const issued = await credentials!.createRegistrationChallenge(userId, session.sessionId, installationId);
    assert.ok(issued);
    if (!issued) return;

    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const signature = sign("sha256", Buffer.from(issued.challenge, "base64url"), privateKey);
    const input = {
      challengeId: issued.challengeId,
      challenge: issued.challenge,
      publicKeyBase64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
      signatureBase64: signature.toString("base64"),
    };
    assert.deepEqual(await credentials!.register(userId, session.sessionId, input), { status: "registered" });
    const stored = await pool!.query(
      "SELECT algorithm, public_key_pem, installation_id FROM user_device_credentials WHERE user_id = $1",
      [userId],
    );
    assert.equal(stored.rows[0].algorithm, "ES256");
    assert.equal(stored.rows[0].installation_id, installationId);
    assert.match(stored.rows[0].public_key_pem, /BEGIN PUBLIC KEY/);
    assert.deepEqual(await credentials!.register(userId, session.sessionId, input), { status: "invalid_proof" });

    await sessions!.logout(userId, session.sessionId);
    const loginChallenge = await credentials!.createLoginChallenge(phone, installationId);
    const loginSignature = sign("sha256", Buffer.from(loginChallenge.challenge, "base64url"), privateKey);
    const loginInput = {
      challengeId: loginChallenge.challengeId,
      installationId,
      challenge: loginChallenge.challenge,
      signatureBase64: loginSignature.toString("base64"),
    };
    const proof = await credentials!.verifyLoginProof(loginInput);
    assert.equal(proof.status, "verified");
    if (proof.status !== "verified") return;

    await pool!.query(
      "INSERT INTO auth_login_state (user_id, consecutive_password_failures, locked_until) VALUES ($1, 0, now() + interval '1 hour') ON CONFLICT (user_id) DO UPDATE SET consecutive_password_failures = 0, locked_until = now() + interval '1 hour'",
      [userId],
    );
    const blockedSession = await sessions!.create(userId, installationId, null, null, "device_signature", proof.credentialId);
    assert.equal(blockedSession.status, "account_locked");
    assert.deepEqual(await credentials!.verifyLoginProof(loginInput), { status: "invalid_proof" });

    await pool!.query("UPDATE auth_login_state SET locked_until = now() - interval '1 second' WHERE user_id = $1", [userId]);
    const secondChallenge = await credentials!.createLoginChallenge(phone, installationId);
    const secondSignature = sign("sha256", Buffer.from(secondChallenge.challenge, "base64url"), privateKey);
    const secondInput = {
      challengeId: secondChallenge.challengeId,
      installationId,
      challenge: secondChallenge.challenge,
      signatureBase64: secondSignature.toString("base64"),
    };
    const secondProof = await credentials!.verifyLoginProof(secondInput);
    assert.equal(secondProof.status, "verified");
    if (secondProof.status !== "verified") return;
    const deviceSession = await sessions!.create(userId, installationId, null, null, "device_signature", secondProof.credentialId);
    assert.equal(deviceSession.status, "created");
    assert.deepEqual(await credentials!.verifyLoginProof(secondInput), { status: "invalid_proof" });
    if (deviceSession.status === "created") {
      const persistedSession = await pool!.query("SELECT auth_method, device_credential_id FROM sessions WHERE id = $1", [deviceSession.sessionId]);
      assert.equal(persistedSession.rows[0].auth_method, "device_signature");
      assert.equal(persistedSession.rows[0].device_credential_id, secondProof.credentialId);

      const outstandingChallenge = await credentials!.createLoginChallenge(phone, installationId);
      const outstandingSignature = sign("sha256", Buffer.from(outstandingChallenge.challenge, "base64url"), privateKey);
      const outstandingInput = {
        challengeId: outstandingChallenge.challengeId,
        installationId,
        challenge: outstandingChallenge.challenge,
        signatureBase64: outstandingSignature.toString("base64"),
      };

      assert.deepEqual(
        await credentials!.revokeCredential(userId, deviceSession.sessionId, "another-installation"),
        { status: "not_found" },
      );
      assert.deepEqual(
        await credentials!.revokeCredential(userId, deviceSession.sessionId, installationId),
        { status: "revoked" },
      );
      assert.deepEqual(await credentials!.verifyLoginProof(outstandingInput), { status: "invalid_proof" });

      const afterRevokeChallenge = await credentials!.createLoginChallenge(phone, installationId);
      const afterRevokeSignature = sign("sha256", Buffer.from(afterRevokeChallenge.challenge, "base64url"), privateKey);
      assert.deepEqual(
        await credentials!.verifyLoginProof({
          challengeId: afterRevokeChallenge.challengeId,
          installationId,
          challenge: afterRevokeChallenge.challenge,
          signatureBase64: afterRevokeSignature.toString("base64"),
        }),
        { status: "invalid_proof" },
      );
      const revokedCredential = await pool!.query(
        "SELECT revoked_at, revoke_reason FROM user_device_credentials WHERE id = $1",
        [secondProof.credentialId],
      );
      assert.ok(revokedCredential.rows[0].revoked_at);
      assert.equal(revokedCredential.rows[0].revoke_reason, "user_removed");
      const sessionAfterRevocation = await sessions!.create(
        userId,
        installationId,
        null,
        null,
        "device_signature",
        secondProof.credentialId,
      );
      assert.deepEqual(sessionAfterRevocation, { status: "invalid_device_credential" });
    }
  });
});

test("device registration challenge cannot be issued for a different installation", { skip: !credentials || !sessions }, async () => {
  await withUser(async (userId) => {
    const session = await sessions!.create(userId, "installation-device-test");
    assert.equal(session.status, "created");
    if (session.status !== "created") return;
    assert.equal(await credentials!.createRegistrationChallenge(userId, session.sessionId, "another-installation"), null);
  });
});
