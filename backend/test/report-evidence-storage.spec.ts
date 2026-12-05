import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import type { ConfigService } from "@nestjs/config";
import { ReportEvidenceStorageService } from "../src/modules/support-safety/report-evidence-storage.service";


function hmac(key:Buffer|string,value:string):Buffer{return createHmac("sha256",key).update(value).digest();}
function sha256(value:string):string{return createHash("sha256").update(value).digest("hex");}
function expectedSigV4(secret:string,date:string,region:string,amzDate:string,scope:string,canonicalRequest:string):string{
  const kDate=hmac("AWS4"+secret,date);
  const kRegion=hmac(kDate,region);
  const kService=hmac(kRegion,"s3");
  const kSigning=hmac(kService,"aws4_request");
  const stringToSign="AWS4-HMAC-SHA256\n"+amzDate+"\n"+scope+"\n"+sha256(canonicalRequest);
  return createHmac("sha256",kSigning).update(stringToSign).digest("hex");
}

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
  const signature=url.searchParams.get("X-Amz-Signature");
  assert.ok(signature);
  const amzDate=url.searchParams.get("X-Amz-Date")!;
  const date=amzDate.slice(0,8);
  const scope=date+"/us-east-1/s3/aws4_request";
  const params=[...url.searchParams.entries()].filter(([key])=>key!=="X-Amz-Signature").sort(([a],[b])=>a<b?-1:a>b?1:0);
  const enc=(value:string)=>encodeURIComponent(value).replace(/[!'()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
  const canonicalQuery=params.map(([key,value])=>enc(key)+"="+enc(value)).join("&");
  const canonicalHeaders="content-length:12345\ncontent-type:image/jpeg\nhost:objects.example.test\n";
  const canonicalRequest="PUT\n"+url.pathname+"\n"+canonicalQuery+"\n"+canonicalHeaders+"content-length;content-type;host\nUNSIGNED-PAYLOAD";
  assert.equal(signature,expectedSigV4("test-secret",date,"us-east-1",amzDate,scope,canonicalRequest));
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

test("version deletion signs the exact object version and refuses unversioned deletion",async()=>{
  const signer=storage({
    OBJECT_STORAGE_ENDPOINT:"https://objects.example.test",
    OBJECT_STORAGE_BUCKET:"dorehami-evidence",
    OBJECT_STORAGE_ACCESS_KEY:"test-access",
    OBJECT_STORAGE_SECRET_KEY:"test-secret",
    OBJECT_STORAGE_REGION:"us-east-1",
    NODE_ENV:"test",
  });
  const originalFetch=globalThis.fetch;
  let requestUrl="";
  let requestInit:RequestInit|undefined;
  globalThis.fetch=(async(input:URL|string|Request,init?:RequestInit)=>{
    requestUrl=String(input);
    requestInit=init;
    return new Response(null,{status:204});
  }) as typeof fetch;
  try {
    await signer.deleteObjectVersion("chat/user-id/attachment-id","version/with+!'()*symbols");
    const url=new URL(requestUrl);
    assert.equal(url.pathname,"/dorehami-evidence/chat/user-id/attachment-id");
    assert.equal(url.searchParams.get("versionId"),"version/with+!'()*symbols");
    assert.equal(requestInit?.method,"DELETE");
    const headers=requestInit?.headers as Record<string,string>;
    const amzDate=headers["x-amz-date"];
    const scope=amzDate.slice(0,8)+"/us-east-1/s3/aws4_request";
    const payloadHash=sha256("");
    const signedNames=["host","x-amz-content-sha256","x-amz-date"];
    const canonicalHeaders="host:objects.example.test\n"+"x-amz-content-sha256:"+payloadHash+"\n"+"x-amz-date:"+amzDate+"\n";
    const canonicalVersionId=encodeURIComponent("version/with+!'()*symbols").replace(/[!\'()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
    const canonicalRequest="DELETE\n"+url.pathname+"\nversionId="+canonicalVersionId+"\n"+canonicalHeaders+signedNames.join(";")+"\n"+payloadHash;
    const expected=expectedSigV4("test-secret",amzDate.slice(0,8),"us-east-1",amzDate,scope,canonicalRequest);
    assert.equal(headers.Authorization,"AWS4-HMAC-SHA256 Credential=test-access/"+scope+", SignedHeaders="+signedNames.join(";")+", Signature="+expected);
  } finally {
    globalThis.fetch=originalFetch;
  }
  await assert.rejects(()=>signer.deleteObjectVersion("chat/user-id/attachment-id","null"));
});

test("version deletion confirms the exact pinned version is absent after a DELETE 404",async()=>{
  const signer=storage({
    OBJECT_STORAGE_ENDPOINT:"https://objects.example.test",
    OBJECT_STORAGE_BUCKET:"dorehami-evidence",
    OBJECT_STORAGE_ACCESS_KEY:"test-access",
    OBJECT_STORAGE_SECRET_KEY:"test-secret",
    NODE_ENV:"test",
  });
  const originalFetch=globalThis.fetch;
  const requests:{url:string;method:string|undefined}[]=[];
  globalThis.fetch=(async(input:URL|string|Request,init?:RequestInit)=>{
    requests.push({url:String(input),method:init?.method});
    return new Response(null,{status:404});
  }) as typeof fetch;
  try {
    await signer.deleteObjectVersion("chat/u/a","version-1");
    assert.equal(requests.length,2);
    assert.equal(requests[0].method,"DELETE");
    assert.equal(requests[1].method,"HEAD");
    assert.equal(new URL(requests[1].url).searchParams.get("versionId"),"version-1");
  } finally {
    globalThis.fetch=originalFetch;
  }
});

test("version deletion does not claim erasure when exact-version HEAD still exists",async()=>{
  const signer=storage({
    OBJECT_STORAGE_ENDPOINT:"https://objects.example.test",
    OBJECT_STORAGE_BUCKET:"dorehami-evidence",
    OBJECT_STORAGE_ACCESS_KEY:"test-access",
    OBJECT_STORAGE_SECRET_KEY:"test-secret",
    NODE_ENV:"test",
  });
  const originalFetch=globalThis.fetch;
  let call=0;
  globalThis.fetch=(async()=>{
    call++;
    return new Response(null,{status:call===1?404:200});
  }) as typeof fetch;
  try {
    await assert.rejects(()=>signer.deleteObjectVersion("chat/u/a","version-1"));
    assert.equal(call,2);
  } finally {
    globalThis.fetch=originalFetch;
  }
});

test("version deletion fails closed when exact-version absence cannot be verified",async()=>{
  const signer=storage({
    OBJECT_STORAGE_ENDPOINT:"https://objects.example.test",
    OBJECT_STORAGE_BUCKET:"dorehami-evidence",
    OBJECT_STORAGE_ACCESS_KEY:"test-access",
    OBJECT_STORAGE_SECRET_KEY:"test-secret",
    NODE_ENV:"test",
  });
  const originalFetch=globalThis.fetch;
  let call=0;
  globalThis.fetch=(async()=>{
    call++;
    return new Response(null,{status:call===1?404:403});
  }) as typeof fetch;
  try {
    await assert.rejects(()=>signer.deleteObjectVersion("chat/u/a","version-1"));
    assert.equal(call,2);
  } finally {
    globalThis.fetch=originalFetch;
  }
});
