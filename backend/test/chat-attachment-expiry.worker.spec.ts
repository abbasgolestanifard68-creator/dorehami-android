import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatAttachmentExpiryWorker } from "../src/modules/messaging/chat-attachment-expiry.worker";

type AttachmentRow = {id:string;storage_key:string;object_version_id:string|null};
function harness(
  row:AttachmentRow|null,
  options:{storageError?:Error;failFinalizeOnce?:boolean}={},
) {
  const calls:{sql:string;params:unknown[]}[]=[];
  let deleted:{key:string;versionId:string}|null=null;
  let finalizeFailed=false;
  const client={query:async(sql:string,params:unknown[]=[])=>{
    calls.push({sql,params});
    if(sql.startsWith("SELECT id,storage_key,object_version_id")) return {rowCount:row?1:0,rows:row?[row]:[]};
    if(sql.includes("SET expired_at=now()") && options.failFinalizeOnce && !finalizeFailed){
      finalizeFailed=true;
      throw new Error("database finalization unavailable");
    }
    return {rowCount:1,rows:[]};
  }};
  const db={isConfigured:true,transaction:async(work:(value:typeof client)=>Promise<unknown>)=>work(client)};
  const storage={deleteObjectVersion:async(key:string,versionId:string)=>{
    if(options.storageError) throw options.storageError;
    deleted={key,versionId};
  }};
  const config={get:(key:string,fallback?:number|string)=>key==="OBJECT_STORAGE_ENDPOINT"?"https://objects.example.test":fallback};
  const worker=new ChatAttachmentExpiryWorker(db as never,storage as never,config as never);
  return {worker,calls,get deleted(){return deleted;}};
}

test("expiry worker deletes the pinned object version before marking metadata expired",async()=>{
  const h=harness({id:"attachment-1",storage_key:"chat/u/a",object_version_id:"v-123"});
  await h.worker.processNext();
  assert.deepEqual(h.deleted,{key:"chat/u/a",versionId:"v-123"});
  assert.match(h.calls.at(-1)!.sql,/SET expired_at=now()/);
});

test("expiry worker fails closed and retries when object version is missing",async()=>{
  const h=harness({id:"attachment-2",storage_key:"chat/u/b",object_version_id:null});
  await h.worker.processNext();
  assert.equal(h.deleted,null);
  assert.match(h.calls.at(-1)!.sql,/deletion_attempts=deletion_attempts\+1/);
  assert.equal(h.calls.at(-1)!.params[0],"attachment-2");
});

test("expiry worker schedules exponential retry when object storage deletion fails",async()=>{
  const h=harness(
    {id:"attachment-3",storage_key:"chat/u/c",object_version_id:"v-789"},
    {storageError:new Error("storage temporarily unavailable")},
  );
  await h.worker.processNext();
  assert.equal(h.deleted,null);
  const retry=h.calls.at(-1)!;
  assert.match(retry.sql,/deletion_attempts=deletion_attempts\+1/);
  assert.match(retry.sql,/next_delete_at=now\(\)\+/);
  assert.equal(retry.params[0],"attachment-3");
  assert.match(String(retry.params[1]),/storage temporarily unavailable/);
});

test("expiry worker retries after provider deletion succeeds but metadata finalization fails",async()=>{
  const h=harness(
    {id:"attachment-4",storage_key:"chat/u/d",object_version_id:"v-456"},
    {failFinalizeOnce:true},
  );
  await h.worker.processNext();
  assert.deepEqual(h.deleted,{key:"chat/u/d",versionId:"v-456"});
  assert.equal(h.calls.filter(call=>call.sql.includes("SET expired_at=now()")).length,1);
  const retry=h.calls.at(-1)!;
  assert.match(retry.sql,/deletion_attempts=deletion_attempts\+1/);
  assert.equal(retry.params[0],"attachment-4");
  assert.match(String(retry.params[1]),/database finalization unavailable/);
});

test("expiry worker does nothing when no expired attachment is due",async()=>{
  const h=harness(null);
  await h.worker.processNext();
  assert.equal(h.deleted,null);
  assert.equal(h.calls.length,1);
  assert.match(h.calls[0].sql,/FOR UPDATE SKIP LOCKED/);
  assert.match(h.calls[0].sql,/deletion_started_at<now\(\)-interval '10 minutes'/);
});
