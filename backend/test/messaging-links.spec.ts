import { test } from "node:test";
import assert from "node:assert/strict";
import { containsDisallowedLink } from "../src/modules/messaging/messaging.service";

test("messaging rejects URL, domain, IP, and email forms",()=>{
  for(const value of [
    "https://example.com/path",
    "www.example.ir",
    "visit example.dev",
    "telegram.me/example",
    "192.168.1.10:8080",
    "user@example.com",
    "ftp://files.example.org",
  ]) assert.equal(containsDisallowedLink(value),true,value);
});

test("messaging accepts ordinary Persian conversation text",()=>{
  assert.equal(containsDisallowedLink("سلام، حالت چطوره؟ امروز دورهمی داریم."),false);
  assert.equal(containsDisallowedLink("لطفاً قوانین گروه را رعایت کنیم."),false);
});
