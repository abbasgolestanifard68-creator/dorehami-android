import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceMimeMatches } from "../src/modules/support-safety/report-evidence-scan.worker";

test("evidence scanner validates declared image and PDF signatures",()=>{
  assert.equal(evidenceMimeMatches(Buffer.from([0xff,0xd8,0xff,0x00]),"image/jpeg"),true);
  assert.equal(evidenceMimeMatches(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),"image/png"),true);
  assert.equal(evidenceMimeMatches(Buffer.from("RIFF0000WEBP","ascii"),"image/webp"),true);
  assert.equal(evidenceMimeMatches(Buffer.from("%PDF-1.7","ascii"),"application/pdf"),true);
  assert.equal(evidenceMimeMatches(Buffer.from("not an image"),"image/png"),false);
  assert.equal(evidenceMimeMatches(Buffer.from("%PDF-1.7","ascii"),"image/jpeg"),false);
});
