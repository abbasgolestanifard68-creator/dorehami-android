import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthorizationService } from "../src/modules/authorization/authorization.service";
import { hasAllRequiredCapabilities } from "../src/modules/authorization/capability-policy";
import type { DatabaseService } from "../src/modules/database/database.service";

function fakeDatabase(
  queryHandler: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>,
): DatabaseService {
  return {
    transaction: async <T>(work: (client: unknown) => Promise<T>) =>
      work({ query: queryHandler }),
  } as unknown as DatabaseService;
}

test("capability policy requires every requested capability", () => {
  assert.equal(hasAllRequiredCapabilities(["finance.read", "finance.reconcile"], ["finance.read"]), true);
  assert.equal(
    hasAllRequiredCapabilities(["finance.read"], ["finance.read", "subscription.plan.manage"]),
    false,
  );
  assert.equal(hasAllRequiredCapabilities([], []), true);
});

test("authorization service resolves only capabilities returned by active server-side assignments", async () => {
  const database = fakeDatabase(async (sql) => {
    assert.match(sql, /assignment\.revoked_at IS NULL/);
    assert.match(sql, /assignment\.expires_at IS NULL OR assignment\.expires_at > now\(\)/);
    return { rows: [{ capability_key: "finance.read" }, { capability_key: "finance.reconcile" }] };
  });
  const authorization = new AuthorizationService(database);
  const capabilities = await authorization.getCapabilities("00000000-0000-4000-8000-000000000001");
  assert.deepEqual([...capabilities].sort(), ["finance.read", "finance.reconcile"]);
  assert.equal(await authorization.hasAllCapabilities("00000000-0000-4000-8000-000000000001", ["finance.read"]), true);
  assert.equal(
    await authorization.hasAllCapabilities("00000000-0000-4000-8000-000000000001", ["finance.read", "subscription.plan.manage"]),
    false,
  );
});

test("queue access requires an unrevoked, unexpired explicit assignment", async () => {
  const database = fakeDatabase(async (sql, values) => {
    assert.match(sql, /staff_queue_assignments/);
    assert.match(sql, /assignment\.revoked_at IS NULL/);
    assert.match(sql, /assignment\.expires_at IS NULL OR assignment\.expires_at > now\(\)/);
    assert.deepEqual(values, ["00000000-0000-4000-8000-000000000001", "user_support"]);
    return { rows: [{ allowed: true }] };
  });
  const authorization = new AuthorizationService(database);
  assert.equal(await authorization.hasQueueAssignment("00000000-0000-4000-8000-000000000001", "user_support"), true);
});

test("queue access is denied when no explicit assignment exists", async () => {
  const database = fakeDatabase(async () => ({ rows: [{ allowed: false }] }));
  const authorization = new AuthorizationService(database);
  assert.equal(await authorization.hasQueueAssignment("00000000-0000-4000-8000-000000000001", "acquisition_support"), false);
});

test("owner capability bypasses per-queue assignment while retaining required capability", async () => {
  let queries = 0;
  const database = fakeDatabase(async (sql) => {
    queries += 1;
    assert.match(sql, /access_role_capabilities/);
    return { rows: [
      { capability_key: "access.roles.manage" },
      { capability_key: "support.user_queue.read" },
    ] };
  });
  const authorization = new AuthorizationService(database);
  assert.equal(
    await authorization.canAccessQueue(
      "00000000-0000-4000-8000-000000000001",
      "user_support",
      "support.user_queue.read",
    ),
    true,
  );
  assert.equal(queries, 1, "owner access should not require an additional queue assignment");
});

test("support staff require both a queue capability and a live queue assignment", async () => {
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("staff_queue_assignments")) return { rows: [{ allowed: true }] };
    return { rows: [{ capability_key: "support.user_queue.read" }] };
  });
  const authorization = new AuthorizationService(database);
  assert.equal(
    await authorization.canAccessQueue(
      "00000000-0000-4000-8000-000000000001",
      "user_support",
      "support.user_queue.read",
    ),
    true,
  );
});

test("queue assignment alone cannot compensate for a missing capability", async () => {
  let queueQueried = false;
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("staff_queue_assignments")) {
      queueQueried = true;
      return { rows: [{ allowed: true }] };
    }
    return { rows: [] };
  });
  const authorization = new AuthorizationService(database);
  assert.equal(
    await authorization.canAccessQueue(
      "00000000-0000-4000-8000-000000000001",
      "user_support",
      "support.user_queue.read",
    ),
    false,
  );
  assert.equal(queueQueried, false);
});


test("acquisition manager capabilities never expose another manager's finance data or payout review", async () => {
  const managerId = "00000000-0000-4000-8000-000000000011";
  const database = fakeDatabase(async (_sql, values) => {
    assert.deepEqual(values, [managerId]);
    return { rows: [
      { capability_key: "acquisition.wallet.read_own" },
      { capability_key: "acquisition.wallet.withdraw_own" },
      { capability_key: "acquisition.link.read_own" },
    ] };
  });
  const authorization = new AuthorizationService(database);
  assert.equal(await authorization.hasAllCapabilities(managerId, ["acquisition.wallet.read_own"]), true);
  assert.equal(await authorization.hasAllCapabilities(managerId, ["finance.payout.review"]), false);
  assert.equal(await authorization.hasAllCapabilities(managerId, ["finance.payout.destination.verify"]), false);
  assert.equal(await authorization.hasAllCapabilities(managerId, ["finance.wallet.policy.manage"]), false);
});

test("technical administrator without finance capability cannot approve or mark withdrawals paid", async () => {
  const technicalAdminId = "00000000-0000-4000-8000-000000000012";
  const database = fakeDatabase(async (_sql, values) => {
    assert.deepEqual(values, [technicalAdminId]);
    return { rows: [
      { capability_key: "technical.system.manage" },
      { capability_key: "technical.logs.read" },
    ] };
  });
  const authorization = new AuthorizationService(database);
  assert.equal(await authorization.hasAllCapabilities(technicalAdminId, ["technical.system.manage"]), true);
  assert.equal(await authorization.hasAllCapabilities(technicalAdminId, ["finance.payout.review"]), false);
  assert.equal(await authorization.hasAllCapabilities(technicalAdminId, ["finance.payout.execute"]), false);
  assert.equal(await authorization.hasAllCapabilities(technicalAdminId, ["finance.wallet.policy.manage"]), false);
});

test("finance review requires explicit review capability and does not inherit from technical role", async () => {
  const financeId = "00000000-0000-4000-8000-000000000013";
  const database = fakeDatabase(async (_sql, values) => {
    assert.deepEqual(values, [financeId]);
    return { rows: [{ capability_key: "finance.payout.review" }] };
  });
  const authorization = new AuthorizationService(database);
  assert.equal(await authorization.hasAllCapabilities(financeId, ["finance.payout.review"]), true);
  assert.equal(await authorization.hasAllCapabilities(financeId, ["finance.payout.execute"]), false);
  assert.equal(await authorization.hasAllCapabilities(financeId, ["finance.wallet.policy.manage"]), false);
});
