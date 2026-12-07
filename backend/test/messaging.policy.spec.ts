import { test } from "node:test";
import assert from "node:assert/strict";
import { containsDisallowedLink } from "../src/modules/messaging/messaging.service";

test("rejects explicit URL schemes and www links", () => {
  assert.equal(containsDisallowedLink("بیشتر در https://example.com بخوانید"), true);
  assert.equal(containsDisallowedLink("www.example.com"), true);
  assert.equal(containsDisallowedLink("ftp://example.com/file"), true);
});

test("rejects registered domains, email addresses and IPv4 literals", () => {
  assert.equal(containsDisallowedLink("example.com"), true);
  assert.equal(containsDisallowedLink("sub.example.ir"), true);
  assert.equal(containsDisallowedLink("product.example.cloud"), true);
  assert.equal(containsDisallowedLink("hello@example.org"), true);
  assert.equal(containsDisallowedLink("192.0.2.10"), true);
});

test("allows ordinary Persian and English text without link-like tokens", () => {
  assert.equal(containsDisallowedLink("سلام، امشب ساعت هشت دورهمی داریم"), false);
  assert.equal(containsDisallowedLink("I will see you at the park tonight"), false);
  assert.equal(containsDisallowedLink("عدد ۱۲۳۴ و کد ۴۵۶۷"), false);
});
