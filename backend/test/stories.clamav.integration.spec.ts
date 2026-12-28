import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { ClamAvStoryScanner } from "../src/modules/stories/stories-media.adapters";

const enabled = process.env.STORIES_CLAMAV_INTEGRATION_TEST === "1";

function pngCrc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) === 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function embedPngText(png: Buffer, keyword: string, value: Buffer): Buffer {
  const keywordBytes = Buffer.from(keyword, "latin1");
  const data = Buffer.concat([keywordBytes, Buffer.from([0]), value]);
  const type = Buffer.from("tEXt", "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([type, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(pngCrc32(crcInput), 0);
  const chunk = Buffer.concat([length, type, data, crc]);
  const iendOffset = png.length - 12;
  assert.equal(png.subarray(iendOffset + 4, iendOffset + 8).toString("ascii"), "IEND");
  return Buffer.concat([png.subarray(0, iendOffset), chunk, png.subarray(iendOffset)]);
}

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
  const infectedPng = embedPngText(cleanPng, "Comment", eicar);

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
