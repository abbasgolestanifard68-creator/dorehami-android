import "reflect-metadata";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import {
  AcquisitionWalletController,
  AdminAcquisitionWithdrawalsController,
  AdminAcquisitionWalletPolicyController,
} from "../src/modules/acquisition-wallet/acquisition-wallet.controller";
import { AccessTokenGuard } from "../src/modules/auth/access-token.guard";
import { SessionService } from "../src/modules/auth/session.service";
import { CapabilitiesGuard } from "../src/modules/authorization/capabilities.guard";
import { AuthorizationService } from "../src/modules/authorization/authorization.service";
import { AcquisitionWalletService } from "../src/modules/acquisition-wallet/acquisition-wallet.service";
import { PayoutDestinationService } from "../src/modules/acquisition-wallet/payout-destination.service";

const managerA = "00000000-0000-4000-8000-000000000011";
const managerB = "00000000-0000-4000-8000-000000000012";
const finance = "00000000-0000-4000-8000-000000000013";
const capabilities = new Map<string, Set<string>>([
  [managerA, new Set(["acquisition.wallet.read_own", "acquisition.wallet.withdraw_own"])],
  [finance, new Set(["finance.payout.review"])],
]);
const calls: Array<{ method: string; args: unknown[] }> = [];
let app: INestApplication;

before(async () => {
  const wallet = {
    getWallet: async (...args: unknown[]) => { calls.push({ method: "getWallet", args }); return { managerId: args[0], balanceIrr: 0 }; },
    listWithdrawals: async (...args: unknown[]) => { calls.push({ method: "listWithdrawals", args }); return []; },
    listFinanceQueue: async (...args: unknown[]) => { calls.push({ method: "listFinanceQueue", args }); return []; },
    reviewWithdrawal: async (...args: unknown[]) => { calls.push({ method: "reviewWithdrawal", args }); return { status: "approved" }; },
    markWithdrawalPaid: async (...args: unknown[]) => { calls.push({ method: "markWithdrawalPaid", args }); return { status: "paid" }; },
    getPolicy: async () => ({ withdrawalsEnabled: false }),
    updatePolicy: async (...args: unknown[]) => ({ actor: args[0] }),
    setWithdrawalsEnabled: async (...args: unknown[]) => ({ actor: args[0], enabled: args[1] }),
    cancelWithdrawal: async (...args: unknown[]) => ({ actor: args[0] }),
  };
  const destinations = {
    list: async (...args: unknown[]) => { calls.push({ method: "listDestinations", args }); return []; },
    create: async (...args: unknown[]) => ({ owner: args[0] }),
    listPendingForFinance: async () => [],
    verify: async (...args: unknown[]) => ({ actor: args[0] }),
    assertEncryptionConfigured: () => undefined,
  };
  const moduleRef = await Test.createTestingModule({
    controllers: [AcquisitionWalletController, AdminAcquisitionWithdrawalsController, AdminAcquisitionWalletPolicyController],
    providers: [
      AccessTokenGuard,
      CapabilitiesGuard,
      { provide: SessionService, useValue: { authenticate: async (token: string) => {
        if (token === "a".repeat(40)) return { userId: managerA, sessionId: "session-a" };
        if (token === "f".repeat(40)) return { userId: finance, sessionId: "session-f" };
        return null;
      } } },
      { provide: AuthorizationService, useValue: { hasAllCapabilities: async (userId: string, required: string[]) =>
        required.every((capability) => capabilities.get(userId)?.has(capability) === true) } },
      { provide: AcquisitionWalletService, useValue: wallet },
      { provide: PayoutDestinationService, useValue: destinations },
    ],
  }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});

after(async () => { await app?.close(); });

test("HTTP boundary rejects missing and invalid bearer tokens", async () => {
  await request(app.getHttpServer()).get("/acquisition-wallet/me").expect(401);
  await request(app.getHttpServer()).get("/acquisition-wallet/me").set("Authorization", `Bearer ${"x".repeat(40)}`).expect(401);
});

test("manager token cannot access finance queue or submit finance review", async () => {
  await request(app.getHttpServer()).get("/admin/finance/acquisition-withdrawals")
    .set("Authorization", `Bearer ${"a".repeat(40)}`).expect(403);
  await request(app.getHttpServer()).post("/admin/finance/acquisition-withdrawals/00000000-0000-4000-8000-000000000099/review")
    .set("Authorization", `Bearer ${"a".repeat(40)}`).send({ decision: "approved" }).expect(403);
});

test("finance review capability alone cannot execute a payout", async () => {
  await request(app.getHttpServer()).post("/admin/finance/acquisition-withdrawals/00000000-0000-4000-8000-000000000099/paid")
    .set("Authorization", `Bearer ${"f".repeat(40)}`).send({ transferReference: "BANK-REF-001" }).expect(403);
});

test("manager wallet HTTP route scopes the result to authenticated identity, ignoring client-supplied manager IDs", async () => {
  calls.length = 0;
  const response = await request(app.getHttpServer()).get(`/acquisition-wallet/me?managerId=${managerB}`)
    .set("Authorization", `Bearer ${"a".repeat(40)}`).expect(200);
  assert.equal(response.body.managerId, managerA);
  assert.deepEqual(calls, [{ method: "getWallet", args: [managerA] }]);
});

test("manager withdrawal history HTTP route uses authenticated identity and ignores query scope", async () => {
  calls.length = 0;
  await request(app.getHttpServer()).get(`/acquisition-wallet/withdrawals?managerId=${managerB}`)
    .set("Authorization", `Bearer ${"a".repeat(40)}`).expect(200);
  assert.deepEqual(calls, [{ method: "listWithdrawals", args: [managerA] }]);
});
