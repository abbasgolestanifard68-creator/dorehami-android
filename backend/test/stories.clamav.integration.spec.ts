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

test("real ClamAV integration: valid clean image and EICAR stream", {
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

  const scanner = scannerFor(port);
  const cleanDigest = createHash("sha256").update(cleanPng).digest("hex");
  const clean = await scanner.scan({
    bytes: cleanPng,
    expectedMediaType: "image/png",
    expectedSha256: cleanDigest,
  });
  assert.equal(clean.verdict, "clean", "valid synthetic PNG must pass Sharp validation and ClamAV");

  const eicar = Buffer.from(
    "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
    "ascii",
  );
  // EICAR is deliberately not a valid image, so exercise the scanner's real TCP/INSTREAM
  // adapter directly; the public scan() path rejects malformed images before AV scanning.
  const scanRaw = (scanner as unknown as {
    scanWithClamAv(bytes: Uint8Array): Promise<boolean>;
  }).scanWithClamAv.bind(scanner);
  assert.equal(await scanRaw(eicar), false, "real ClamAV must return an infected verdict for the EICAR stream");
});
