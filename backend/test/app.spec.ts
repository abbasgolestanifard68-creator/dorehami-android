import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';

let app: INestApplication;

before(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
});

after(async () => {
  await app.close();
});

test('liveness endpoint reports the API process as alive', async () => {
  const response = await request(app.getHttpServer()).get('/v1/health/live').expect(200);
  assert.equal(response.body.status, 'ok');
  assert.equal(response.body.check, 'liveness');
});

test('OTP endpoint stays unavailable until a real provider is configured', async () => {
  const response = await request(app.getHttpServer())
    .post('/v1/auth/otp/request')
    .send({ phone: '+989121234567', installationId: 'device-123' })
    .expect(503);
  assert.equal(response.body.code, 'OTP_PROVIDER_NOT_CONFIGURED');
});

test('OTP endpoint rejects malformed phone input', async () => {
  await request(app.getHttpServer())
    .post('/v1/auth/otp/request')
    .send({ phone: '123', installationId: 'device-123' })
    .expect(400);
});

test('readiness endpoint reflects PostgreSQL connectivity', async () => {
  const response = await request(app.getHttpServer()).get('/v1/health/ready');
  if (process.env.DATABASE_URL) {
    assert.equal(response.status, 200);
    assert.equal(response.body.checks.database, 'ok');
  } else {
    assert.equal(response.status, 503);
    assert.equal(response.body.reason, 'database_not_configured');
  }
});
