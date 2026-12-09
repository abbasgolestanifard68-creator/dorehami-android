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

async function withUser(work: (id: string, username: string) => Promise<void>): Promise<void> {
  assert.ok(pool);
  const id = randomUUID();
  const username = "test_" + id.replace(/-/g, "").slice(0, 20);
  await pool.query(
    "INSERT INTO users (id, username, date_of_birth, age_verified_at, age_policy_version) VALUES ($1, $2, DATE '1990-01-01', now(), 'test-v1')",
    [id, username],
  );
  try { await work(id, username); } finally { await pool.query("DELETE FROM users WHERE id = $1", [id]); }
}

test("device public-key registration requires a session-bound one-time P-256 proof", { skip: !credentials || !sessions }, async () => {
  await withUser(async (userId, username) => {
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
    const loginChallenge = await credentials!.createLoginChallenge(username, installationId);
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
    const secondChallenge = await credentials!.createLoginChallenge(username, installationId);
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

      const outstandingChallenge = await credentials!.createLoginChallenge(username, installationId);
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
      const [racingChallenge, revokeResult] = await Promise.all([
        credentials!.createLoginChallenge(username, installationId),
        credentials!.revokeCredential(userId, deviceSession.sessionId, installationId),
      ]);
      assert.deepEqual(revokeResult, { status: "revoked" });
      assert.deepEqual(await credentials!.verifyLoginProof(outstandingInput), { status: "invalid_proof" });
      assert.deepEqual(await credentials!.verifyLoginProof({
        challengeId: racingChallenge.challengeId,
        installationId,
        challenge: racingChallenge.challenge,
        signatureBase64: outstandingSignature.toString("base64"),
      }), { status: "invalid_proof" });
      const remainingChallenges = await pool!.query(
        "SELECT count(*)::int AS count FROM auth_device_challenges WHERE credential_id = $1 AND purpose = 'device_login' AND consumed_at IS NULL",
        [secondProof.credentialId],
      );
      assert.equal(remainingChallenges.rows[0].count, 0);

      const afterRevokeChallenge = await credentials!.createLoginChallenge(username, installationId);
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


test("device login challenges are generic, installation-bound, expiring and atomically single-use", { skip: !credentials || !sessions }, async () => {
  await withUser(async (userId, username) => {
    const installationId = "installation-challenge-test";
    const session = await sessions!.create(userId, installationId);
    assert.equal(session.status, "created");
    if (session.status !== "created") return;

    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const registration = await credentials!.createRegistrationChallenge(userId, session.sessionId, installationId);
    assert.ok(registration);
    if (!registration) return;
    const registrationSignature = sign("sha256", Buffer.from(registration.challenge, "base64url"), privateKey);
    assert.deepEqual(await credentials!.register(userId, session.sessionId, {
      challengeId: registration.challengeId,
      challenge: registration.challenge,
      publicKeyBase64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
      signatureBase64: registrationSignature.toString("base64"),
    }), { status: "registered" });
    await sessions!.logout(userId, session.sessionId);

    const unknownUsernameChallenge = await credentials!.createLoginChallenge("unknown_test_user", installationId);
    const knownUsernameChallenge = await credentials!.createLoginChallenge(username, installationId);
    assert.deepEqual(Object.keys(unknownUsernameChallenge).sort(), Object.keys(knownUsernameChallenge).sort());
    assert.equal(unknownUsernameChallenge.challenge.length, knownUsernameChallenge.challenge.length);
    assert.equal(unknownUsernameChallenge.expiresInSeconds, knownUsernameChallenge.expiresInSeconds);

    const wrongInstallChallenge = await credentials!.createLoginChallenge(username, installationId);
    const wrongInstallSignature = sign("sha256", Buffer.from(wrongInstallChallenge.challenge, "base64url"), privateKey);
    const wrongInstallInput = {
      challengeId: wrongInstallChallenge.challengeId,
      installationId: "different-installation",
      challenge: wrongInstallChallenge.challenge,
      signatureBase64: wrongInstallSignature.toString("base64"),
    };
    assert.deepEqual(await credentials!.verifyLoginProof(wrongInstallInput), { status: "invalid_proof" });

    const concurrentChallenge = await credentials!.createLoginChallenge(username, installationId);
    const concurrentSignature = sign("sha256", Buffer.from(concurrentChallenge.challenge, "base64url"), privateKey);
    const concurrentInput = {
      challengeId: concurrentChallenge.challengeId,
      installationId,
      challenge: concurrentChallenge.challenge,
      signatureBase64: concurrentSignature.toString("base64"),
    };
    const concurrentResults = await Promise.all([
      credentials!.verifyLoginProof(concurrentInput),
      credentials!.verifyLoginProof(concurrentInput),
    ]);
    assert.equal(concurrentResults.filter((result) => result.status === "verified").length, 1);
    assert.equal(concurrentResults.filter((result) => result.status === "invalid_proof").length, 1);

    const badProofChallenge = await credentials!.createLoginChallenge(username, installationId);
    const badProofSignature = sign("sha256", Buffer.from(badProofChallenge.challenge, "base64url"), privateKey);
    const badProofInput = {
      challengeId: badProofChallenge.challengeId,
      installationId,
      challenge: badProofChallenge.challenge,
      signatureBase64: Buffer.alloc(64, 7).toString("base64"),
    };
    assert.deepEqual(await credentials!.verifyLoginProof(badProofInput), { status: "invalid_proof" });
    assert.deepEqual(await credentials!.verifyLoginProof({
      ...badProofInput,
      signatureBase64: badProofSignature.toString("base64"),
    }), { status: "invalid_proof" });

    const expiredChallenge = await credentials!.createLoginChallenge(username, installationId);
    const expiredSignature = sign("sha256", Buffer.from(expiredChallenge.challenge, "base64url"), privateKey);
    await pool!.query("UPDATE auth_device_challenges SET created_at = now() - interval '10 minutes', expires_at = now() - interval '1 second' WHERE id = $1", [expiredChallenge.challengeId]);
    assert.deepEqual(await credentials!.verifyLoginProof({
      challengeId: expiredChallenge.challengeId,
      installationId,
      challenge: expiredChallenge.challenge,
      signatureBase64: expiredSignature.toString("base64"),
    }), { status: "invalid_proof" });
  });
});


test("device login challenge issuance is capped per account across installations", { skip: !credentials || !sessions }, async () => {
  await withUser(async (userId, username) => {
    const installationId = "installation-hourly-cap";
    const session = await sessions!.create(userId, installationId);
    assert.equal(session.status, "created");
    if (session.status !== "created") return;
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const registration = await credentials!.createRegistrationChallenge(userId, session.sessionId, installationId);
    assert.ok(registration);
    if (!registration) return;
    const registrationSignature = sign("sha256", Buffer.from(registration.challenge, "base64url"), privateKey);
    assert.deepEqual(await credentials!.register(userId, session.sessionId, {
      challengeId: registration.challengeId,
      challenge: registration.challenge,
      publicKeyBase64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
      signatureBase64: registrationSignature.toString("base64"),
    }), { status: "registered" });
    await sessions!.logout(userId, session.sessionId);

    const issued = [];
    for (let index = 0; index < 12; index += 1) {
      issued.push(await credentials!.createLoginChallenge(username, installationId));
    }
    const persisted = await pool!.query(
      "SELECT count(*)::int AS count FROM auth_device_challenges WHERE user_id = $1 AND purpose = 'device_login' AND created_at > now() - interval '1 hour'",
      [userId],
    );
    assert.equal(persisted.rows[0].count, 10);
    const signature = sign("sha256", Buffer.from(issued[11].challenge, "base64url"), privateKey);
    assert.deepEqual(await credentials!.verifyLoginProof({
      challengeId: issued[11].challengeId,
      installationId,
      challenge: issued[11].challenge,
      signatureBase64: signature.toString("base64"),
    }), { status: "invalid_proof" });
  });
});


test("registration challenge issued during logout cannot be used after logout commits", { skip: !credentials || !sessions }, async () => {
  await withUser(async (userId) => {
    const installationId = "installation-registration-logout-race";
    const session = await sessions!.create(userId, installationId);
    assert.equal(session.status, "created");
    if (session.status !== "created") return;

    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const [issued, logoutResult] = await Promise.all([
      credentials!.createRegistrationChallenge(userId, session.sessionId, installationId),
      sessions!.logout(userId, session.sessionId),
    ]);

    assert.deepEqual(logoutResult, { revoked: true });
    if (issued) {
      const signature = sign("sha256", Buffer.from(issued.challenge, "base64url"), privateKey);
      const result = await credentials!.register(userId, session.sessionId, {
        challengeId: issued.challengeId,
        challenge: issued.challenge,
        publicKeyBase64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
        signatureBase64: signature.toString("base64"),
      });
      assert.deepEqual(result, { status: "invalid_proof" });
    }

    const storedCredentials = await pool!.query(
      "SELECT count(*)::int AS count FROM user_device_credentials WHERE user_id = $1 AND installation_id = $2",
      [userId, installationId],
    );
    assert.equal(storedCredentials.rows[0].count, 0);
    assert.equal(
      await credentials!.createRegistrationChallenge(userId, session.sessionId, installationId),
      null,
    );
  });
});
