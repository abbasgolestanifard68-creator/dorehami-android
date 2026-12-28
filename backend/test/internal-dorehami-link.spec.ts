import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInternalDorehamiLink } from "../src/common/security/internal-dorehami-link";

test("accepts each approved internal Dorehami link kind", () => {
  assert.deepEqual(parseInternalDorehamiLink("dorehami://profile/abbas_1"), {
    kind: "profile",
    username: "abbas_1",
  });
  assert.deepEqual(parseInternalDorehamiLink("dorehami://invite/invite_token_123456"), {
    kind: "invite",
    token: "invite_token_123456",
  });
  assert.deepEqual(parseInternalDorehamiLink("dorehami://group/group_identifier_123"), {
    kind: "group",
    id: "group_identifier_123",
  });
  assert.deepEqual(parseInternalDorehamiLink("dorehami://channel/channel_identifier_123"), {
    kind: "channel",
    id: "channel_identifier_123",
  });
});

test("rejects external schemes and unknown resource kinds", () => {
  for (const value of [
    "https://example.com",
    "http://dorehami/profile/abbas",
    "javascript://profile/abbas",
    "dorehami://settings/anything",
    "dorehami:/profile/abbas",
  ]) {
    assert.equal(parseInternalDorehamiLink(value), null, value);
  }
});

test("rejects query, fragment, encoded path and path traversal", () => {
  for (const value of [
    "dorehami://profile/abbas?next=https://example.com",
    "dorehami://profile/abbas#fragment",
    "dorehami://profile/%2e%2e",
    "dorehami://profile/../admin",
    "dorehami://profile/abbas/extra",
    "dorehami://profile:443/abbas",
    "dorehami://user@profile/abbas",
  ]) {
    assert.equal(parseInternalDorehamiLink(value), null, value);
  }
});

test("rejects malformed identifiers and whitespace", () => {
  for (const value of [
    "dorehami://profile/",
    "dorehami://profile/a b",
    "dorehami://invite/short",
    "dorehami://group/short",
    "dorehami://channel/short",
    " dorehami://profile/abbas",
    "dorehami://profile/abbas\n",
  ]) {
    assert.equal(parseInternalDorehamiLink(value), null, JSON.stringify(value));
  }
});
