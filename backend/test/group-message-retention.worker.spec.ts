import { test } from "node:test";
import assert from "node:assert/strict";
import { GroupMessageRetentionWorker } from "../src/modules/messaging/group-message-retention.worker";

test("group retention worker redacts only group message content older than 24 hours in bounded batches",async()=>{
  let capturedSql="";
  const client={query:async(sql:string)=>{capturedSql=sql;return {rowCount:17,rows:[]};}};
  const db={isConfigured:true,transaction:async(work:(value:typeof client)=>Promise<unknown>)=>work(client)};
  const worker=new GroupMessageRetentionWorker(db as never);
  const redacted=await worker.processBatch();
  assert.equal(redacted,17);
  assert.match(capturedSql,/cv\.kind='group'/);
  assert.match(capturedSql,/interval '24 hours'/);
  assert.match(capturedSql,/LIMIT 500/);
  assert.match(capturedSql,/FOR UPDATE OF m SKIP LOCKED/);
  assert.match(capturedSql,/UPDATE chat_messages/);
  assert.match(capturedSql,/SET body='\[expired\]'/);
});

test("group retention worker does not redact anything when database is not configured",async()=>{
  let called=false;
  const db={isConfigured:false,transaction:async()=>{called=true;return {rowCount:1};}};
  const worker=new GroupMessageRetentionWorker(db as never);
  assert.equal(await worker.processBatch(),0);
  assert.equal(called,false);
});

test("concurrent retention batches are coalesced within one worker instance",async()=>{
  let release!:()=>void;
  let calls=0;
  const waiting=new Promise<void>(resolve=>{release=resolve;});
  const client={query:async()=>{calls++;await waiting;return {rowCount:1,rows:[]};}};
  const db={isConfigured:true,transaction:async(work:(value:typeof client)=>Promise<unknown>)=>work(client)};
  const worker=new GroupMessageRetentionWorker(db as never);
  const first=worker.processBatch();
  await Promise.resolve();
  const second=await worker.processBatch();
  release();
  const result=await first;
  assert.equal(second,0);
  assert.equal(result,1);
  assert.equal(calls,1);
});
