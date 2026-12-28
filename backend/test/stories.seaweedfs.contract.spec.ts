import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  GetBucketLifecycleConfigurationCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  PutBucketLifecycleConfigurationCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
  PutObjectTaggingCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";

const enabled = process.env.STORIES_S3_CONTRACT_TEST === "1";

test("SeaweedFS S3 contract: version pinning, conditional replay, exact tagging and deletion", {
  skip: !enabled,
}, async () => {
  const endpoint = process.env.STORIES_S3_ENDPOINT;
  assert.ok(endpoint, "STORIES_S3_ENDPOINT is required when the contract test is enabled");

  const client = new S3Client({
    region: "us-east-1",
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: "dorehami-contract-test",
      secretAccessKey: "synthetic-only-not-a-real-secret",
    },
    maxAttempts: 1,
  });
  const bucket = `dorehami-contract-${randomUUID().replaceAll("-", "").slice(0, 20)}`;

  async function removeAllVersions(): Promise<void> {
    const listed = await client.send(new ListObjectVersionsCommand({ Bucket: bucket }));
    for (const version of listed.Versions ?? []) {
      if (version.Key && version.VersionId) {
        await client.send(new DeleteObjectCommand({
          Bucket: bucket,
          Key: version.Key,
          VersionId: version.VersionId,
        }));
      }
    }
    for (const marker of listed.DeleteMarkers ?? []) {
      if (marker.Key && marker.VersionId) {
        await client.send(new DeleteObjectCommand({
          Bucket: bucket,
          Key: marker.Key,
          VersionId: marker.VersionId,
        }));
      }
    }
  }

  try {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    await client.send(new PutBucketVersioningCommand({
      Bucket: bucket,
      VersioningConfiguration: { Status: "Enabled" },
    }));
    const versioning = await client.send(new GetBucketVersioningCommand({ Bucket: bucket }));
    assert.equal(versioning.Status, "Enabled", "bucket versioning must be explicitly enabled");

    const replayKey = "replay/one-upload.png";
    const originalBytes = Buffer.from("synthetic-stories-upload-v1");
    const first = await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: replayKey,
      Body: originalBytes,
      ContentType: "image/png",
      IfNoneMatch: "*",
      Tagging: "state=quarantine",
    }));
    assert.ok(first.VersionId && first.VersionId !== "null", "first PUT must return an immutable VersionId");
    const firstVersionId = first.VersionId;

    await assert.rejects(
      client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: replayKey,
        Body: Buffer.from("replayed-overwrite"),
        ContentType: "image/png",
        IfNoneMatch: "*",
        Tagging: "state=quarantine",
      })),
      (error: unknown) => {
        const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
        return candidate.$metadata?.httpStatusCode === 412 ||
          candidate.name === "PreconditionFailed";
      },
      "replaying a conditional upload must be rejected with 412",
    );

    const versionsAfterReplay = await client.send(new ListObjectVersionsCommand({
      Bucket: bucket,
      Prefix: replayKey,
    }));
    assert.equal(versionsAfterReplay.Versions?.length, 1, "replay must not create another object version");
    assert.equal(versionsAfterReplay.Versions?.[0]?.VersionId, firstVersionId);

    const raceKey = "race/one-winner.png";
    const raceResults = await Promise.allSettled([
      client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: raceKey,
        Body: Buffer.from("race-writer-a"),
        IfNoneMatch: "*",
        Tagging: "state=quarantine",
      })),
      client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: raceKey,
        Body: Buffer.from("race-writer-b"),
        IfNoneMatch: "*",
        Tagging: "state=quarantine",
      })),
    ]);
    const raceWinners = raceResults.filter((result) => result.status === "fulfilled");
    const raceLosers = raceResults.filter((result) => result.status === "rejected");
    assert.equal(raceWinners.length, 1, "exactly one concurrent conditional PUT may win");
    assert.equal(raceLosers.length, 1, "the competing conditional PUT must lose");
    const raceError = raceLosers[0];
    assert.ok(raceError.status === "rejected");
    const raceFailure = raceError.reason as { name?: string; $metadata?: { httpStatusCode?: number } };
    assert.ok(
      raceFailure.$metadata?.httpStatusCode === 412 || raceFailure.name === "PreconditionFailed",
      "the losing concurrent PUT must fail with 412",
    );
    const raceVersions = await client.send(new ListObjectVersionsCommand({
      Bucket: bucket,
      Prefix: raceKey,
    }));
    assert.equal(raceVersions.Versions?.length, 1, "concurrent replay must leave exactly one stored version");

    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: replayKey }));
    assert.equal(head.VersionId, firstVersionId);
    assert.equal(head.ContentType, "image/png");
    assert.equal(head.ContentLength, originalBytes.length);

    const exactRead = await client.send(new GetObjectCommand({
      Bucket: bucket,
      Key: replayKey,
      VersionId: firstVersionId,
    }));
    assert.ok(exactRead.Body);
    assert.deepEqual(Buffer.from(await exactRead.Body.transformToByteArray()), originalBytes);

    await client.send(new PutObjectTaggingCommand({
      Bucket: bucket,
      Key: replayKey,
      VersionId: firstVersionId,
      Tagging: { TagSet: [{ Key: "state", Value: "published" }] },
    }));
    const exactTags = await client.send(new GetObjectTaggingCommand({
      Bucket: bucket,
      Key: replayKey,
      VersionId: firstVersionId,
    }));
    assert.deepEqual(
      exactTags.TagSet?.map((tag) => [tag.Key, tag.Value]),
      [["state", "published"]],
      "tag promotion must apply to the exact scanned version",
    );

    const deleteKey = "cleanup/two-versions.bin";
    const old = await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: deleteKey,
      Body: Buffer.from("old-version"),
      Tagging: "state=quarantine",
    }));
    assert.ok(old.VersionId && old.VersionId !== "null");
    const current = await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: deleteKey,
      Body: Buffer.from("current-version"),
      Tagging: "state=published",
    }));
    assert.ok(current.VersionId && current.VersionId !== "null");
    assert.notEqual(current.VersionId, old.VersionId);

    await client.send(new DeleteObjectCommand({
      Bucket: bucket,
      Key: deleteKey,
      VersionId: old.VersionId,
    }));

    const currentHead = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: deleteKey }));
    assert.equal(currentHead.VersionId, current.VersionId, "deleting an old version must preserve the current version");
    const currentRead = await client.send(new GetObjectCommand({
      Bucket: bucket,
      Key: deleteKey,
      VersionId: current.VersionId,
    }));
    assert.ok(currentRead.Body);
    assert.equal(
      Buffer.from(await currentRead.Body.transformToByteArray()).toString("utf8"),
      "current-version",
    );

    await client.send(new PutBucketLifecycleConfigurationCommand({
      Bucket: bucket,
      LifecycleConfiguration: {
        Rules: [{
          ID: "quarantine-only-contract",
          Status: "Enabled",
          Filter: { Tag: { Key: "state", Value: "quarantine" } },
          Expiration: { Days: 1 },
          NoncurrentVersionExpiration: { NoncurrentDays: 1 },
        }],
      },
    }));
    const lifecycle = await client.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }));
    const quarantineRule = lifecycle.Rules?.find((rule) => rule.ID === "quarantine-only-contract");
    assert.ok(quarantineRule, "provider must accept and return the quarantine lifecycle rule");
    assert.equal(quarantineRule.Filter?.Tag?.Key, "state");
    assert.equal(quarantineRule.Filter?.Tag?.Value, "quarantine");
    assert.equal(quarantineRule.Expiration?.Days, 1);
    assert.equal(quarantineRule.NoncurrentVersionExpiration?.NoncurrentDays, 1);
  } finally {
    try {
      await removeAllVersions();
      await client.send(new DeleteBucketCommand({ Bucket: bucket }));
    } finally {
      client.destroy();
    }
  }
});
