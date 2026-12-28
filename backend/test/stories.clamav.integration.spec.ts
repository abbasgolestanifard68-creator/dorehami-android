import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { ClamAvStoryScanner } from "../src/modules/stories/stories-media.adapters";

const enabled = process.env.STORIES_CLAMAV_INTEGRATION_TEST === "1";

function scannerFor(port: number): ClamAvStoryScanner {
  const config = {
    getOrThrow: () => "127.0.0.1",
    get: (key: string, fallback: number) => key === "STORIES_SCANNER_PORT" ? port : fallback,
  };
  return new ClamAvStoryScanner(config as never);
}

test("real ClamAV integration: clean image accepted and EICAR-bearing image rejected", {
  skip: !enabled,
  timeout: 120_000,
}, async () => {
  const port = Number(process.env.STORIES_SCANNER_PORT ?? "3310");
  assert.ok(Number.isInteger(port) && port > 0 && port < 65_536);

  const cleanPng = await sharp({
    create: {
      width: 2,
      height: 2,
      channels: 4,
      background: { r: 20, g: 80, b: 140, alpha: 1 },
    },
  }).png().toBuffer();

  const eicar = Buffer.from(
    "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
    "ascii",
  );
  const infectedPng = Buffer.concat([cleanPng, Buffer.from("\\n"), eicar]);

  // Ensure the EICAR fixture remains a decodable PNG, so the adapter reaches ClamAV.
  const decoded = await sharp(infectedPng, { failOn: "error" }).metadata();
  assert.equal(decoded.format, "png");

  const scanner = scannerFor(port);
  const cleanDigest = createHash("sha256").update(cleanPng).digest("hex");
  const clean = await scanner.scan({
    bytes: cleanPng,
    expectedMediaType: "image/png",
    expectedSha256: cleanDigest,
  });
  assert.equal(clean.verdict, "clean");

  const infectedDigest = createHash("sha256").update(infectedPng).digest("hex");
  const infected = await scanner.scan({
    bytes: infectedPng,
    expectedMediaType: "image/png",
    expectedSha256: infectedDigest,
  });
  assert.equal(infected.verdict, "infected", "ClamAV must detect the EICAR signature inside a decodable image payload");
});
