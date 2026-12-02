import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { verifyDeviceProof, verifyDeviceProofPem } from "../src/modules/auth/device-credential.service";

test("device proof accepts a valid P-256 signature for the exact challenge", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const challenge = Buffer.from("one-time-dorehami-challenge");
  const signature = sign("sha256", challenge, privateKey);
  const publicKeyBase64 = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  assert.equal(verifyDeviceProof(publicKeyBase64, challenge.toString("base64url"), signature.toString("base64")), true);
});

test("device proof rejects a different challenge", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const signature = sign("sha256", Buffer.from("challenge-a"), privateKey);
  const publicKeyBase64 = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  assert.equal(verifyDeviceProof(publicKeyBase64, Buffer.from("challenge-b").toString("base64url"), signature.toString("base64")), false);
});

test("device proof rejects non-P-256 keys and malformed input", () => {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rsaPublic = rsa.publicKey.export({ type: "spki", format: "der" }).toString("base64");
  assert.equal(verifyDeviceProof(rsaPublic, Buffer.from("challenge").toString("base64url"), "AA=="), false);
  assert.equal(verifyDeviceProof("not-a-key", "not-a-challenge", "not-a-signature"), false);
});

test("stored PEM device proof accepts a valid P-256 signature", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const challenge = Buffer.from("dorehami-device-login");
  const signature = sign("sha256", challenge, privateKey);
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  assert.equal(verifyDeviceProofPem(publicKeyPem, challenge.toString("base64url"), signature.toString("base64")), true);
  assert.equal(verifyDeviceProofPem(publicKeyPem, Buffer.from("different").toString("base64url"), signature.toString("base64")), false);
});
