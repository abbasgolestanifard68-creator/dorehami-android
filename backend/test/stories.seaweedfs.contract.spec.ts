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
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const enabled = process.env.STORIES_S3_CONTRACT_TEST === "1";

function s3Client(endpoint: string, accessKeyId: string, secretAccessKey: string): S3Client {
  return new S3Client({
    region: "us-east-1",
    endpoint,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 1,
  });
}

function isAccessDenied(error: unknown): boolean {
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return [401, 403].includes(candidate.$metadata?.httpStatusCode ?? 0) || candidate.name === "AccessDenied";
}

test("SeaweedFS S3 contract: private access, version pinning, replay, tagging and exact deletion", {
  skip: !enabled,
}, async () => {
  const endpoint = process.env.STORIES_S3_ENDPOINT;
  assert.ok(endpoint, "STORIES_S3_ENDPOINT is required when the contract test is enabled");

  const admin = s3Client(endpoint, "dorehami-ci-admin", "dorehami-ci-admin-secret");
  const app = s3Client(endpoint, "dorehami-ci-app", "dorehami-ci-app-secret");
  const wrongCredentials = s3Client(endpoint, "unknown-access-key", "unknown-secret-key");
  const bucket = `dorehami-contract-${randomUUID().replaceAll("-", "").slice(0, 20)}`;

  async function removeAllVersions(): Promise<void> {
    const listed = await admin.send(new ListObjectVersionsCommand({ Bucket: bucket }));
    for (const version of listed.Versions ?? []) {
      if (version.Key && version.VersionId) {
        await admin.send(new DeleteObjectCommand({
          Bucket: bucket,
          Key: version.Key,
          VersionId: version.VersionId,
        }));
      }
    }
    for (const marker of listed.DeleteMarkers ?? []) {
      if (marker.Key && marker.VersionId) {
        await admin.send(new DeleteObjectCommand({
          Bucket: bucket,
          Key: marker.Key,
          VersionId: marker.VersionId,
        }));
      }
    }
  }

  try {
    await admin.send(new CreateBucketCommand({ Bucket: bucket }));
    await admin.send(new PutBucketVersioningCommand({
      Bucket: bucket,
      VersioningConfiguration: { Status: "Enabled" },
    }));
    const versioning = await admin.send(new GetBucketVersioningCommand({ Bucket: bucket }));
    assert.equal(versioning.Status, "Enabled", "bucket versioning must be explicitly enabled");

    const authProbe = await app.send(new PutObjectCommand({
      Bucket: bucket,
      Key: "auth/app-write-probe.txt",
      Body: Buffer.from("app-identity-write-ok"),
    }));
    assert.ok(authProbe.VersionId, "least-privilege app identity must be allowed to write objects");

    const replayKey = "replay/one-upload.png";
    const originalBytes = Buffer.from("synthetic-stories-upload-v1");
    const signedUploadUrl = await getSignedUrl(app, new PutObjectCommand({
      Bucket: bucket,
      Key: replayKey,
      ContentType: "image/png",
      ContentLength: originalBytes.length,
      IfNoneMatch: "*",
      Tagging: "state=quarantine",
    }), { expiresIn: 60, unhoistableHeaders: new Set(["x-amz-tagging"]) });
    const firstUpload = await fetch(signedUploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "image/png",
        "If-None-Match": "*",
        "x-amz-tagging": "state=quarantine",
      },
      body: originalBytes,
    });
    const firstUploadBody = await firstUpload.text();
    assert.equal(firstUpload.status, 200, `signed upload grant must accept the first private PUT: ${firstUploadBody}`);

    const head = await app.send(new HeadObjectCommand({ Bucket: bucket, Key: replayKey }));
    assert.ok(head.VersionId && head.VersionId !== "null", "signed PUT must create an immutable version");
    const firstVersionId = head.VersionId;

    const anonymousRead = await fetch(`${endpoint.replace(/\/$/, "")}/${bucket}/${replayKey}`);
    assert.ok([401, 403].includes(anonymousRead.status), "anonymous HTTP reads must be denied for a stored object");

    const signedReadUrl = await getSignedUrl(app, new GetObjectCommand({
      Bucket: bucket,
      Key: replayKey,
      VersionId: firstVersionId,
    }), { expiresIn: 60 });
    const signedRead = await fetch(signedReadUrl);
    assert.equal(signedRead.status, 200, "a short-lived signed GET must read the private exact version");
    assert.deepEqual(Buffer.from(await signedRead.arrayBuffer()), originalBytes);

    await assert.rejects(
      wrongCredentials.send(new GetObjectCommand({ Bucket: bucket, Key: replayKey })),
      isAccessDenied,
      "unknown access keys must be rejected",
    );

    await assert.rejects(
      app.send(new PutBucketLifecycleConfigurationCommand({
        Bucket: bucket,
        LifecycleConfiguration: { Rules: [] },
      })),
      isAccessDenied,
      "the app identity must not have bucket-administration privileges",
    );

    const replayResponse = await fetch(signedUploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "image/png",
        "If-None-Match": "*",
        "x-amz-tagging": "state=quarantine",
      },
      body: originalBytes,
    });
    assert.equal(replayResponse.status, 412, "replaying the signed conditional upload must be rejected with 412");

    const versionsAfterReplay = await admin.send(new ListObjectVersionsCommand({
      Bucket: bucket,
      Prefix: replayKey,
    }));
    assert.equal(versionsAfterReplay.Versions?.length, 1, "replay must not create another object version");
    assert.equal(versionsAfterReplay.Versions?.[0]?.VersionId, firstVersionId);

    assert.equal(head.VersionId, firstVersionId);
    assert.equal(head.ContentType, "image/png");
    assert.equal(head.ContentLength, originalBytes.length);

    const exactRead = await app.send(new GetObjectCommand({
      Bucket: bucket,
      Key: replayKey,
      VersionId: firstVersionId,
    }));
    assert.ok(exactRead.Body);
    assert.deepEqual(Buffer.from(await exactRead.Body.transformToByteArray()), originalBytes);

    await app.send(new PutObjectTaggingCommand({
      Bucket: bucket,
      Key: replayKey,
      VersionId: firstVersionId,
      Tagging: { TagSet: [{ Key: "state", Value: "published" }] },
    }));
    const exactTags = await app.send(new GetObjectTaggingCommand({
      Bucket: bucket,
      Key: replayKey,
      VersionId: firstVersionId,
    }));
    assert.deepEqual(
      exactTags.TagSet?.map((tag) => [tag.Key, tag.Value]),
      [["state", "published"]],
      "tag promotion must apply to the exact scanned version",
    );

    const raceKey = "race/one-winner.png";
    const raceResults = await Promise.allSettled([
      app.send(new PutObjectCommand({
        Bucket: bucket,
        Key: raceKey,
        Body: Buffer.from("race-writer-a"),
        IfNoneMatch: "*",
        Tagging: "state=quarantine",
      })),
      app.send(new PutObjectCommand({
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
    const raceVersions = await admin.send(new ListObjectVersionsCommand({
      Bucket: bucket,
      Prefix: raceKey,
    }));
    assert.equal(raceVersions.Versions?.length, 1, "concurrent replay must leave exactly one stored version");

    const deleteKey = "cleanup/two-versions.bin";
    const old = await app.send(new PutObjectCommand({
      Bucket: bucket,
      Key: deleteKey,
      Body: Buffer.from("old-version"),
      Tagging: "state=quarantine",
    }));
    assert.ok(old.VersionId && old.VersionId !== "null");
    const current = await app.send(new PutObjectCommand({
      Bucket: bucket,
      Key: deleteKey,
      Body: Buffer.from("current-version"),
      Tagging: "state=published",
    }));
    assert.ok(current.VersionId && current.VersionId !== "null");
    assert.notEqual(current.VersionId, old.VersionId);

    await app.send(new DeleteObjectCommand({
      Bucket: bucket,
      Key: deleteKey,
      VersionId: old.VersionId,
    }));

    const currentHead = await app.send(new HeadObjectCommand({ Bucket: bucket, Key: deleteKey }));
    assert.equal(currentHead.VersionId, current.VersionId, "deleting an old version must preserve the current version");
    const currentRead = await app.send(new GetObjectCommand({
      Bucket: bucket,
      Key: deleteKey,
      VersionId: current.VersionId,
    }));
    assert.ok(currentRead.Body);
    assert.equal(
      Buffer.from(await currentRead.Body.transformToByteArray()).toString("utf8"),
      "current-version",
    );

    await admin.send(new PutBucketLifecycleConfigurationCommand({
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
    const lifecycle = await admin.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }));
    const quarantineRule = lifecycle.Rules?.find((rule) => rule.ID === "quarantine-only-contract");
    assert.ok(quarantineRule, "provider must accept and return the quarantine lifecycle rule");
    assert.equal(quarantineRule.Filter?.Tag?.Key, "state");
    assert.equal(quarantineRule.Filter?.Tag?.Value, "quarantine");
    assert.equal(quarantineRule.Expiration?.Days, 1);
    assert.equal(quarantineRule.NoncurrentVersionExpiration?.NoncurrentDays, 1);
  } finally {
    try {
      await removeAllVersions();
      await admin.send(new DeleteBucketCommand({ Bucket: bucket }));
    } finally {
      admin.destroy();
      app.destroy();
      wrongCredentials.destroy();
    }
  }
});
