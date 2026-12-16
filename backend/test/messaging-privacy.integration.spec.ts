import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

test("all user privacy settings default to everyone and can be changed", {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const client = await pool.connect();
  const username = "privacy_" + randomUUID().replace(/-/g, "").slice(0, 20);
  try {
    await client.query("BEGIN");
    const account = await client.query(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'test') RETURNING id`,
      [username],
    );
    const userId = account.rows[0].id;

    await client.query("INSERT INTO user_privacy_settings (user_id) VALUES ($1)", [userId]);
    const defaults = await client.query(
      "SELECT direct_message_visibility, call_visibility, online_status_visibility, instagram_visibility, story_viewer_list_visibility FROM user_privacy_settings WHERE user_id=$1",
      [userId],
    );
    assert.equal(defaults.rows[0].direct_message_visibility, "everyone");
    assert.equal(defaults.rows[0].call_visibility, "everyone");
    assert.equal(defaults.rows[0].online_status_visibility, "everyone");
    assert.equal(defaults.rows[0].instagram_visibility, "everyone");
    assert.equal(defaults.rows[0].story_viewer_list_visibility, "everyone");

    await client.query(
      "UPDATE user_privacy_settings SET direct_message_visibility='friends_only', call_visibility='nobody', online_status_visibility='friends_only', instagram_visibility='nobody', story_viewer_list_visibility='friends_only' WHERE user_id=$1",
      [userId],
    );
    const changed = await client.query(
      "SELECT direct_message_visibility, call_visibility, online_status_visibility, instagram_visibility, story_viewer_list_visibility FROM user_privacy_settings WHERE user_id=$1",
      [userId],
    );
    assert.equal(changed.rows[0].direct_message_visibility, "friends_only");
    assert.equal(changed.rows[0].call_visibility, "nobody");
    assert.equal(changed.rows[0].online_status_visibility, "friends_only");
    assert.equal(changed.rows[0].instagram_visibility, "nobody");
    assert.equal(changed.rows[0].story_viewer_list_visibility, "friends_only");
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
