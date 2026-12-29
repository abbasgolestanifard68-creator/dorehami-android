import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseService } from "../src/modules/database/database.service";
import { DeviceCredentialService } from "../src/modules/auth/device-credential.service";

test("registration challenge locks the active user before the session", async () => {
  const statements: string[] = [];
  const fakeClient = {
    query: async (statement: string) => {
      statements.push(statement);
      if (statement.includes("FROM users")) {
        return { rowCount: 1, rows: [{ id: "user-id" }] };
      }
      if (statement.includes("FROM sessions")) {
        return { rowCount: 1, rows: [{ installation_id: "installation-id" }] };
      }
      return { rowCount: 1, rows: [] };
    },
  };
  const fakeDatabase = {
    transaction: async (work: (client: never) => Promise<unknown>) => work(fakeClient as never),
  } as unknown as DatabaseService;

  const service = new DeviceCredentialService(fakeDatabase);
  const issued = await service.createRegistrationChallenge(
    "user-id",
    "session-id",
    "installation-id",
  );

  assert.ok(issued);
  assert.equal(statements.length, 3);
  assert.match(statements[0], /FROM users/);
  assert.match(statements[0], /status = 'active'/);
  assert.match(statements[0], /age_verified_at IS NOT NULL/);
  assert.match(statements[0], /FOR UPDATE/);
  assert.match(statements[1], /FROM sessions/);
  assert.match(statements[1], /FOR UPDATE/);
  assert.match(statements[2], /INSERT INTO auth_device_challenges/);
});
