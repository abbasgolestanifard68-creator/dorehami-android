import "reflect-metadata";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AcquisitionWalletController,
  AdminAcquisitionWithdrawalsController,
  AdminAcquisitionWalletPolicyController,
} from "../src/modules/acquisition-wallet/acquisition-wallet.controller";
import { REQUIRED_CAPABILITIES } from "../src/modules/authorization/require-capabilities.decorator";

const managerA = "00000000-0000-4000-8000-000000000011";
const managerB = "00000000-0000-4000-8000-000000000012";
const finance = "00000000-0000-4000-8000-000000000013";

function capability(target: object, method: string): string[] | undefined {
  const handler = (target as Record<string, unknown>)[method];
  return Reflect.getMetadata(REQUIRED_CAPABILITIES, handler as object);
}

test("manager wallet and payout-destination routes require own-wallet capabilities", () => {
  assert.deepEqual(capability(AcquisitionWalletController.prototype, "getMine"), ["acquisition.wallet.read_own"]);
  assert.deepEqual(capability(AcquisitionWalletController.prototype, "listDestinations"), ["acquisition.wallet.read_own"]);
  assert.deepEqual(capability(AcquisitionWalletController.prototype, "listMine"), ["acquisition.wallet.read_own"]);
  assert.deepEqual(capability(AcquisitionWalletController.prototype, "createDestination"), ["acquisition.wallet.withdraw_own"]);
  assert.deepEqual(capability(AcquisitionWalletController.prototype, "create"), ["acquisition.wallet.withdraw_own"]);
});

test("finance review, payout execution, destination verification and policy mutation are separately gated", () => {
  assert.deepEqual(capability(AdminAcquisitionWithdrawalsController.prototype, "list"), ["finance.payout.review"]);
  assert.deepEqual(capability(AdminAcquisitionWithdrawalsController.prototype, "review"), ["finance.payout.review"]);
  assert.deepEqual(capability(AdminAcquisitionWithdrawalsController.prototype, "markPaid"), ["finance.payout.execute"]);
  assert.deepEqual(capability(AdminAcquisitionWithdrawalsController.prototype, "verifyDestination"), ["finance.payout.destination.verify"]);
  assert.deepEqual(capability(AdminAcquisitionWalletPolicyController.prototype, "updatePolicy"), ["finance.wallet.policy.manage"]);
  assert.deepEqual(capability(AdminAcquisitionWalletPolicyController.prototype, "setWithdrawalsState"), ["finance.wallet.policy.manage"]);
});

test("manager endpoints derive data scope from authenticated identity, never request body", async () => {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const wallet = {
    getWallet: async (...args: unknown[]) => { calls.push({ method: "getWallet", args }); return { manager: args[0] }; },
    listWithdrawals: async (...args: unknown[]) => { calls.push({ method: "listWithdrawals", args }); return []; },
  };
  const destinations = {
    list: async (...args: unknown[]) => { calls.push({ method: "listDestinations", args }); return []; },
  };
  const controller = new AcquisitionWalletController(wallet as never, destinations as never);
  const request = { auth: { userId: managerA, sessionId: "session-a" } } as never;

  await controller.getMine(request);
  await controller.listDestinations(request);
  await controller.listMine(request);

  assert.deepEqual(calls, [
    { method: "getWallet", args: [managerA] },
    { method: "listDestinations", args: [managerA] },
    { method: "listWithdrawals", args: [managerA] },
  ]);
  assert.notEqual(managerA, managerB);
});

test("finance queue and review methods do not accept manager identity from client input", async () => {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const wallet = {
    listFinanceQueue: async (...args: unknown[]) => { calls.push({ method: "listFinanceQueue", args }); return []; },
    reviewWithdrawal: async (...args: unknown[]) => { calls.push({ method: "reviewWithdrawal", args }); return { status: "approved" }; },
  };
  const destinations = { listPendingForFinance: async () => [] };
  const controller = new AdminAcquisitionWithdrawalsController(wallet as never, destinations as never);
  const request = { auth: { userId: finance, sessionId: "finance-session" } } as never;
  const withdrawalId = "00000000-0000-4000-8000-000000000099";

  await controller.list();
  await controller.review(request, withdrawalId, { decision: "approved" } as never);

  assert.deepEqual(calls, [
    { method: "listFinanceQueue", args: [] },
    { method: "reviewWithdrawal", args: [finance, withdrawalId, "approved", undefined] },
  ]);
});
