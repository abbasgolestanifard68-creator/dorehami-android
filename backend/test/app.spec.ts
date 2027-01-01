import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { ApiExceptionFilter } from "../src/common/filters/api-exception.filter";
import { requestIdMiddleware } from "../src/common/http/request-id";

let app: INestApplication;

before(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix("v1");
  app.use(requestIdMiddleware);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
});

after(async () => {
  await app.close();
});

test("liveness endpoint reports the API process as alive", async () => {
  const response = await request(app.getHttpServer()).get("/v1/health/live").expect(200);
  assert.equal(response.body.status, "ok");
  assert.equal(response.body.check, "liveness");
});

test("map status requires a valid authenticated session", async () => {
  const response = await request(app.getHttpServer())
    .get("/v1/map/status")
    .expect(401);
  assert.equal(response.body.error.code, "UNAUTHENTICATED");
});

test("legacy OTP endpoint is retired under username/password authentication", async () => {
  const response = await request(app.getHttpServer())
    .post("/v1/auth/otp/request")
    .send({ phone: "+989121234567", installationId: "device-123456", intent: "sign_in" })
    .expect(410);
  assert.equal(response.body.error.code, "LEGACY_PHONE_AUTH_DISABLED");
  assert.ok(response.body.error.requestId);
});

test("OTP endpoint rejects malformed phone input with a standard error envelope", async () => {
  const response = await request(app.getHttpServer())
    .post("/v1/auth/otp/request")
    .send({ phone: "123", installationId: "device-123456", intent: "sign_in" })
    .expect(400);
  assert.equal(response.body.error.code, "VALIDATION_ERROR");
  assert.ok(response.body.error.requestId);
});

test("OTP endpoint rejects unknown fields", async () => {
  const response = await request(app.getHttpServer())
    .post("/v1/auth/otp/request")
    .send({ phone: "+989121234567", installationId: "device-123456", intent: "sign_in", otp: "123456" })
    .expect(400);
  assert.equal(response.body.error.code, "VALIDATION_ERROR");
});

test("mandatory update policy is server-driven", async () => {
  const response = await request(app.getHttpServer())
    .get("/v1/app/version-policy?platform=android&version=0.0.1")
    .expect(200);
  assert.equal(response.body.updateRequired, true);
});

test("readiness endpoint reflects PostgreSQL connectivity", async () => {
  const response = await request(app.getHttpServer()).get("/v1/health/ready");
  if (process.env.DATABASE_URL) {
    assert.equal(response.status, 200);
    assert.equal(response.body.checks.database, "ok");
  } else {
    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, "DATABASE_NOT_CONFIGURED");
  }
});

test("password login rejects malformed input before database access", async () => {
  const response = await request(app.getHttpServer())
    .post("/v1/auth/password/login")
    .send({ phone: "123", password: "short", installationId: "device-123456" })
    .expect(400);
  assert.equal(response.body.error.code, "VALIDATION_ERROR");
});

test("legacy phone/password login is retired", async () => {
  const response = await request(app.getHttpServer())
    .post("/v1/auth/password/login")
    .send({ phone: "+989121234567", password: "correct-horse-battery-1", installationId: "device-123456" })
    .expect(410);
  assert.equal(response.body.error.code, "LEGACY_PHONE_AUTH_DISABLED");
});


test("password setup rejects malformed or mismatched credentials at the HTTP boundary", async () => {
  const response = await request(app.getHttpServer())
    .post("/v1/auth/password/setup")
    .send({
      onboardingToken: "short",
      password: "a-secure-password",
      passwordConfirmation: "a-different-password",
      installationId: "device-123456",
    })
    .expect(400);
  assert.equal(response.body.error.code, "VALIDATION_ERROR");
});


test("Stories feed requires an authenticated account", async () => {
  const response = await request(app.getHttpServer()).get("/v1/stories/feed").expect(401);
  assert.equal(response.body.error.code, "UNAUTHENTICATED");
});
