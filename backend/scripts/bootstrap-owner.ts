import { Pool } from "pg";

const CONFIRMATION = "ASSIGN_INITIAL_OWNER_ROLE";

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  const ownerUserId = process.env.BOOTSTRAP_OWNER_USER_ID;
  const confirmation = process.env.BOOTSTRAP_OWNER_CONFIRMATION;
  const isProduction = process.env.NODE_ENV === "production";
  const productionApproval = process.env.BOOTSTRAP_OWNER_PRODUCTION_APPROVAL;

  if (!connectionString) throw new Error("DATABASE_URL is required.");
  if (!ownerUserId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerUserId)) {
    throw new Error("BOOTSTRAP_OWNER_USER_ID must be a valid UUID.");
  }
  if (confirmation !== CONFIRMATION) {
    throw new Error("Set BOOTSTRAP_OWNER_CONFIRMATION=" + CONFIRMATION + " to explicitly authorize this one-time operation.");
  }
  if (isProduction && productionApproval !== "I_APPROVE_PRODUCTION_OWNER_BOOTSTRAP") {
    throw new Error("Production bootstrap requires BOOTSTRAP_OWNER_PRODUCTION_APPROVAL=I_APPROVE_PRODUCTION_OWNER_BOOTSTRAP.");
  }

  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5000,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('dorehami:initial-owner-bootstrap')::bigint)",
    );

    const existingOwner = await client.query(
      `SELECT id
       FROM user_role_assignments
       WHERE role_key = 'owner' AND revoked_at IS NULL
       LIMIT 1
       FOR UPDATE`,
    );
    if (existingOwner.rowCount) {
      throw new Error("An active owner already exists. Initial owner bootstrap is one-time and will not replace or add another owner.");
    }

    const user = await client.query<{ id: string }>(
      `SELECT id
       FROM users
       WHERE id = $1::uuid
         AND status = 'active'
         AND age_verified_at IS NOT NULL
       FOR UPDATE`,
      [ownerUserId],
    );
    if (!user.rowCount) {
      throw new Error("The requested owner account was not found, is inactive, or has not passed account eligibility verification.");
    }

    const assignment = await client.query<{ id: string }>(
      `INSERT INTO user_role_assignments (
         user_id, role_key, assigned_by_user_id, assignment_reason
       )
       VALUES ($1::uuid, 'owner', NULL, 'One-time explicit owner bootstrap')
       RETURNING id`,
      [ownerUserId],
    );

    await client.query(
      `INSERT INTO audit_logs (action, target_type, target_id, metadata)
       VALUES (
         'rbac.owner.initial_bootstrap',
         'user',
         $1,
         jsonb_build_object('assignmentId', $2::text, 'bootstrapScript', true)
       )`,
      [ownerUserId, assignment.rows[0].id],
    );

    await client.query("COMMIT");
    process.stdout.write("Initial owner role assigned successfully. No other role was modified.\\n");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Owner bootstrap failed") + "\\n");
  process.exitCode = 1;
});
