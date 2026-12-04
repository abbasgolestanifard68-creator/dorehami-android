import { test } from "node:test";
import assert from "node:assert/strict";
import type { ConfigService } from "@nestjs/config";
import { ReportEvidenceStorageService } from "../src/modules/support-safety/report-evidence-storage.service";

function storage(config:Record<string,string>):ReportEvidenceStorageService {
  const service={get:(key:string,fallback?:string)=>config[key]??fallback} as unknown as ConfigService;
  return new ReportEvidenceStorageService(service);
}

test("evidence upload URL is short-lived and signs exact content type and size",()=>{
  const signer=storage({
    OBJECT_STORAGE_ENDPOINT:"https://objects.example.test",
    OBJECT_STORAGE_BUCKET:"dorehami-evidence",
    OBJECT_STORAGE_ACCESS_KEY:"test-access",
    OBJECT_STORAGE_SECRET_KEY:"test-secret",
    OBJECT_STORAGE_REGION:"us-east-1",
    NODE_ENV:"test",
  });
  const result=signer.createUploadUrl("quarantine/user-id/evidence-id","image/jpeg",12345);
  const url=new URL(result.url);
  assert.equal(url.origin,"https://objects.example.test");
  assert.equal(url.pathname,"/dorehami-evidence/quarantine/user-id/evidence-id");
  assert.equal(url.searchParams.get("X-Amz-Algorithm"),"AWS4-HMAC-SHA256");
  assert.equal(url.searchParams.get("X-Amz-Expires"),"300");
  assert.equal(url.searchParams.get("X-Amz-SignedHeaders"),"content-length;content-type;host");
  assert.ok(url.searchParams.get("X-Amz-Signature"));
  assert.deepEqual(result.headers,{"content-type":"image/jpeg","content-length":"12345"});
  assert.equal(result.expiresInSeconds,300);
  assert.equal(url.searchParams.has("test-secret"),false);
});

test("evidence upload signing fails closed without private storage credentials",()=>{
  const signer=storage({NODE_ENV:"test"});
  assert.throws(()=>signer.createUploadUrl("quarantine/u/e","image/png",10),(error:unknown)=>typeof error==="object"&&error!==null&&"response" in error&&(error as {response?:{code?:string}}).response?.code==="EVIDENCE_STORAGE_NOT_CONFIGURED");
});

test("clean evidence download links are short-lived and signed",()=>{
  const signer=storage({
    OBJECT_STORAGE_ENDPOINT:"https://objects.example.test",
    OBJECT_STORAGE_BUCKET:"dorehami-evidence",
    OBJECT_STORAGE_ACCESS_KEY:"test-access",
    OBJECT_STORAGE_SECRET_KEY:"test-secret",
    OBJECT_STORAGE_REGION:"us-east-1",
    NODE_ENV:"test",
  });
  const url=new URL(signer.createDownloadUrl("quarantine/user-id/evidence-id",60,"version-abc123"));
  assert.equal(url.searchParams.get("X-Amz-Expires"),"60");
  assert.equal(url.searchParams.get("X-Amz-SignedHeaders"),"host");
  assert.ok(url.searchParams.get("X-Amz-Signature"));
});
