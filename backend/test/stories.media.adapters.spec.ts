import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type AddressInfo } from "node:net";
import { ClamAvStoryScanner } from "../src/modules/stories/stories-media.adapters";
import sharp from "sharp";

async function validPng(): Promise<Buffer> {
  return sharp({
    create: {
      width: 1,
      height: 1,
      channels: 4,
      background: { r: 12, g: 34, b: 56, alpha: 1 },
    },
  }).png().toBuffer();
}

async function withClamAvReply(reply: string, run: (port: number) => Promise<void>): Promise<void> {
  const server = createServer((socket) => {
    socket.on("data", () => undefined);
    socket.on("end", () => socket.end(Buffer.from(reply + "\0")));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await run(port);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

function scannerFor(port: number): ClamAvStoryScanner {
  const config = {
    getOrThrow: () => "127.0.0.1",
    get: (_key: string, fallback: number) => _key === "STORIES_SCANNER_PORT" ? port : fallback,
  };
  return new ClamAvStoryScanner(config as never);
}

test("ClamAV adapter reports clean only after image decode and clean scanner verdict", async () => {
  const png = await validPng();
  await withClamAvReply("stream: OK", async (port) => {
    const digest = createHash("sha256").update(png).digest("hex");
    const result = await scannerFor(port).scan({
      bytes: png,
      expectedMediaType: "image/png",
      expectedSha256: digest,
    });
    assert.equal(result.verdict, "clean");
    assert.equal(result.detectedMediaType, "image/png");
    assert.equal(result.width, 1);
    assert.equal(result.height, 1);
    assert.equal(result.sha256, digest);
  });
});

test("ClamAV adapter rejects infected content", async () => {
  const png = await validPng();
  await withClamAvReply("stream: Eicar-Test-Signature FOUND", async (port) => {
    const digest = createHash("sha256").update(png).digest("hex");
    const result = await scannerFor(port).scan({
      bytes: png,
      expectedMediaType: "image/png",
      expectedSha256: digest,
    });
    assert.equal(result.verdict, "infected");
  });
});

test("ClamAV adapter fails closed for malformed image bytes without scanner bypass", async () => {
  await withClamAvReply("stream: OK", async (port) => {
    const bytes = Buffer.from("not-an-image");
    const digest = createHash("sha256").update(bytes).digest("hex");
    const result = await scannerFor(port).scan({
      bytes,
      expectedMediaType: "image/png",
      expectedSha256: digest,
    });
    assert.equal(result.verdict, "infected");
  });
});
