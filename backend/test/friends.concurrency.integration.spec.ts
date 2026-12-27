import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool, type PoolClient } from "pg";
import { DatabaseService } from "../src/modules/database/database.service";
import { FriendsService } from "../src/modules/friends/friends.service";

const databaseUrl = process.env.DATABASE_URL;

function httpStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value = error as { getStatus?: () => number; status?: number };
  return value.getStatus?.() ?? value.status;
}

test("friendship pair mutations remain consistent under PostgreSQL concurrency", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 12 });
  let database: DatabaseService | undefined;

  try {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      let userIds: string[] = [];
      try {
        const suffix = randomUUID().replace(/-/g, "").slice(0, 18);
        const usernames = Array.from({ length: 13 }, (_, index) => `r${index}_${suffix}`);
        const inserted = await pool.query(
          `INSERT INTO users (username, age_verified_at, age_policy_version)
           SELECT username, now(), 'test'
           FROM unnest($1::varchar[]) AS names(username)
           RETURNING id, username`,
          [usernames],
        );
        const users = new Map(inserted.rows.map((row) => [row.username, row]));
        userIds = inserted.rows.map((row) => row.id);
        assert.equal(userIds.length, 13);
    
        if (!database) {
          const config = {
            get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined,
          } as unknown as ConfigService;
          database = new DatabaseService(config);
        }
        const friends = new FriendsService(database);
    
        // Two reciprocal sends must serialize to one pending relationship, not two rows.
        const [alice, bob] = usernames.slice(0, 2).map((name) => users.get(name)!);
        const reciprocal = await Promise.all([
          friends.sendRequest(alice.id, bob.username),
          friends.sendRequest(bob.id, alice.username),
        ]);
        assert.deepEqual(
          reciprocal.map((result) => result.status).sort(),
          ["incoming_request_already_pending", "request_sent"].sort(),
        );
        const reciprocalRows = await pool.query(
          `SELECT id, status FROM friendship_requests
           WHERE LEAST(requester_user_id, addressee_user_id) = LEAST($1::uuid, $2::uuid)
             AND GREATEST(requester_user_id, addressee_user_id) = GREATEST($1::uuid, $2::uuid)
             AND status IN ('pending', 'accepted')`,
          [alice.id, bob.id],
        );
        assert.equal(reciprocalRows.rowCount, 1);
        assert.equal(reciprocalRows.rows[0].status, "pending");
    
        // Accept-vs-remove: either removal observes the accepted row, or acceptance
        // follows a no-op removal. The pair must never end in a duplicate/pending state.
        const [removeRequester, removeRecipient] = usernames.slice(2, 4).map((name) => users.get(name)!);
        const removeRequest = await friends.sendRequest(removeRequester.id, removeRecipient.username);
        assert.equal(removeRequest.status, "request_sent");
        if (removeRequest.status !== "request_sent") throw new Error("Expected a newly created request");
        const [acceptResult, removeResult] = await Promise.allSettled([
          friends.acceptRequest(removeRecipient.id, removeRequest.requestId),
          friends.removeFriend(removeRequester.id, removeRecipient.id),
        ]);
        assert.equal(acceptResult.status, "fulfilled");
        if (removeResult.status === "rejected") assert.equal(httpStatus(removeResult.reason), 404);
        const removeRows = await pool.query(
          `SELECT status FROM friendship_requests
           WHERE requester_user_id = $1 AND addressee_user_id = $2`,
          [removeRequester.id, removeRecipient.id],
        );
        assert.equal(removeRows.rowCount, 1);
        assert.ok(["accepted", "removed"].includes(removeRows.rows[0].status));
    
        // Accept-vs-block: the block must win as the final access-control state,
        // regardless of which transaction acquires the pair lock first.
        const [blocker, blocked] = usernames.slice(4, 6).map((name) => users.get(name)!);
        const blockRequest = await friends.sendRequest(blocker.id, blocked.username);
        assert.equal(blockRequest.status, "request_sent");
        if (blockRequest.status !== "request_sent") throw new Error("Expected a newly created request");
        const [concurrentAccept, concurrentBlock] = await Promise.allSettled([
          friends.acceptRequest(blocked.id, blockRequest.requestId),
          friends.blockUser(blocked.id, blocker.id),
        ]);
        assert.equal(concurrentBlock.status, "fulfilled");
        if (concurrentAccept.status === "rejected") {
          assert.equal(httpStatus(concurrentAccept.reason), 404);
        }
        const blockState = await pool.query(
          "SELECT 1 FROM user_blocks WHERE blocker_user_id = $1 AND blocked_user_id = $2",
          [blocked.id, blocker.id],
        );
        assert.equal(blockState.rowCount, 1);
        const blockedRelationship = await pool.query(
          `SELECT status FROM friendship_requests
           WHERE requester_user_id = $1 AND addressee_user_id = $2`,
          [blocker.id, blocked.id],
        );
        assert.equal(blockedRelationship.rowCount, 1);
        assert.ok(["canceled", "removed"].includes(blockedRelationship.rows[0].status));
    
        // Friends-of-friends eligibility must be revoked immediately when the
        // common friend is blocked by either endpoint.
        const [fofSender, fofTarget, commonFriend] = usernames.slice(6, 9).map((name) => users.get(name)!);
        await pool.query(
          `INSERT INTO friendship_requests
           (requester_user_id, addressee_user_id, status, accepted_at)
           VALUES ($1, $2, 'accepted', now()), ($3, $2, 'accepted', now())`,
          [fofSender.id, commonFriend.id, fofTarget.id],
        );
        await friends.setFriendRequestVisibility(fofTarget.id, "friends_of_friends");
        const eligible = await friends.sendRequest(fofSender.id, fofTarget.username);
        assert.equal(eligible.status, "request_sent");
        if (eligible.status !== "request_sent") throw new Error("Expected request eligibility through a common friend");
        await friends.cancelRequest(fofSender.id, eligible.requestId);
        await friends.blockUser(fofTarget.id, commonFriend.id);
        await assert.rejects(
          () => friends.sendRequest(fofSender.id, fofTarget.username),
          (error: unknown) => httpStatus(error) === 404,
        );

        // Block-vs-unblock must serialize as one of the two valid sequential
        // outcomes. The friendship must remain removed in either ordering.
        const [raceOwner, raceTarget] = usernames.slice(9, 11).map((name) => users.get(name)!);
        await pool.query(
          `INSERT INTO friendship_requests
           (requester_user_id, addressee_user_id, status, accepted_at)
           VALUES ($1, $2, 'accepted', now())`,
          [raceOwner.id, raceTarget.id],
        );
        const [racingBlock, racingUnblock] = await Promise.allSettled([
          friends.blockUser(raceOwner.id, raceTarget.id),
          friends.unblockUser(raceOwner.id, raceTarget.id),
        ]);
        assert.equal(racingBlock.status, "fulfilled");
        if (racingUnblock.status === "rejected") {
          assert.equal(httpStatus(racingUnblock.reason), 404);
        }
        const raceBlockState = await pool.query(
          "SELECT 1 FROM user_blocks WHERE blocker_user_id = $1 AND blocked_user_id = $2",
          [raceOwner.id, raceTarget.id],
        );
        assert.ok([0, 1].includes(raceBlockState.rowCount ?? 0));
        const raceFriendshipState = await pool.query(
          `SELECT status FROM friendship_requests
           WHERE requester_user_id = $1 AND addressee_user_id = $2`,
          [raceOwner.id, raceTarget.id],
        );
        assert.equal(raceFriendshipState.rowCount, 1);
        assert.equal(raceFriendshipState.rows[0].status, "removed");

        // Privacy update vs request creation must serialize on the target
        // account row. Either the request linearizes first or the privacy
        // change does; after both complete, nobody must reject a fresh send.
        const [privacySender, privacyTarget] = usernames.slice(11, 13).map((name) => users.get(name)!);
        const [privacyRaceSend, privacyRaceUpdate] = await Promise.allSettled([
          friends.sendRequest(privacySender.id, privacyTarget.username),
          friends.setFriendRequestVisibility(privacyTarget.id, "nobody"),
        ]);
        assert.equal(privacyRaceUpdate.status, "fulfilled");
        if (privacyRaceSend.status === "fulfilled") {
          assert.equal(privacyRaceSend.value.status, "request_sent");
          if (privacyRaceSend.value.status === "request_sent") {
            await friends.cancelRequest(privacySender.id, privacyRaceSend.value.requestId);
          }
        } else {
          assert.equal(httpStatus(privacyRaceSend.reason), 404);
        }
        assert.deepEqual(
          await friends.getFriendRequestVisibility(privacyTarget.id),
          { friendRequestVisibility: "nobody" },
        );
        await assert.rejects(
          () => friends.sendRequest(privacySender.id, privacyTarget.username),
          (error: unknown) => httpStatus(error) === 404,
        );
      } finally {
          if (userIds.length) {
            await pool.query(
              `DELETE FROM friendship_requests
               WHERE requester_user_id = ANY($1::uuid[]) OR addressee_user_id = ANY($1::uuid[])`,
              [userIds],
            );
            await pool.query(
              `DELETE FROM user_blocks
               WHERE blocker_user_id = ANY($1::uuid[]) OR blocked_user_id = ANY($1::uuid[])`,
              [userIds],
            );
            await pool.query("DELETE FROM user_privacy_settings WHERE user_id = ANY($1::uuid[])", [userIds]);
            await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
          }
      }
    }
  } finally {
    await database?.onModuleDestroy();
    await pool.end();
  }
});

test("acceptance waits for account lifecycle lock and rejects after account suspension commits", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 8 });
  let database: DatabaseService | undefined;
  let lockClient: PoolClient | null = null;
  let userIds: string[] = [];
  try {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 18);
    const usernames = [`accept_race_a_${suffix}`, `accept_race_b_${suffix}`];
    const inserted = await pool.query(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       SELECT username, now(), 'test' FROM unnest($1::varchar[]) AS names(username)
       RETURNING id, username`,
      [usernames],
    );
    userIds = inserted.rows.map((row) => row.id);
    const [requester, addressee] = inserted.rows;
    const config = { get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined } as unknown as ConfigService;
    database = new DatabaseService(config);
    const friends = new FriendsService(database);
    const created = await friends.sendRequest(requester.id, addressee.username);
    assert.equal(created.status, "request_sent");
    if (created.status !== "request_sent") throw new Error("Expected a pending request");

    const acquiredLockClient = await pool.connect();
    lockClient = acquiredLockClient;
    await acquiredLockClient.query("BEGIN");
    await acquiredLockClient.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [requester.id]);

    const accepting = friends.acceptRequest(addressee.id, created.requestId);
    let waiting = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const activity = await pool.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE wait_event_type = 'Lock'
           AND query ILIKE '%SELECT id FROM users%'
           AND query ILIKE '%FOR UPDATE%'
         LIMIT 1`,
      );
      if (activity.rowCount) { waiting = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(waiting, true, "acceptance should be waiting for the locked account row");
    await acquiredLockClient.query("UPDATE users SET status = 'suspended' WHERE id = $1", [requester.id]);
    await acquiredLockClient.query("COMMIT");
    await assert.rejects(() => accepting, (error: unknown) => httpStatus(error) === 404);

    const row = await pool.query("SELECT status FROM friendship_requests WHERE id = $1", [created.requestId]);
    assert.equal(row.rows[0]?.status, "pending");
  } finally {
    const clientToRelease = lockClient as PoolClient | null;
    if (clientToRelease) {
      await clientToRelease.query("ROLLBACK").catch(() => undefined);
      clientToRelease.release();
    }
    if (userIds.length) {
      await pool.query("DELETE FROM friendship_requests WHERE requester_user_id = ANY($1::uuid[]) OR addressee_user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    }
    await database?.onModuleDestroy();
    await pool.end();
  }
});
