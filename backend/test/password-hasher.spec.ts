import { test } from "node:test";
import assert from "node:assert/strict";
import { PasswordHasherService } from "../src/modules/auth/password-hasher.service";

test("password hashing uses Argon2id and never returns plaintext", async () => {
  const hasher = new PasswordHasherService();
  const password = "Dorehami-Test-Password-2026!";
  const encoded = await hasher.hash(password);
  assert.match(encoded, /^\$argon2id\$/);
  assert.notEqual(encoded, password);
  assert.equal(await hasher.verify(encoded, password), true);
  assert.equal(await hasher.verify(encoded, "incorrect-password"), false);
});

test("password hashing generates a distinct salted hash for repeated input", async () => {
  const hasher = new PasswordHasherService();
  const password = "Dorehami-Test-Password-2026!";
  const [first, second] = await Promise.all([hasher.hash(password), hasher.hash(password)]);
  assert.notEqual(first, second);
  assert.equal(await hasher.verify(first, password), true);
  assert.equal(await hasher.verify(second, password), true);
});

test("malformed hashes fail closed", async () => {
  const hasher = new PasswordHasherService();
  assert.equal(await hasher.verify("not-an-argon2-hash", "candidate"), false);
  assert.equal(hasher.needsRehash("not-an-argon2-hash"), true);
});
