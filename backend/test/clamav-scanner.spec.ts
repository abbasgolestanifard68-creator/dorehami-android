import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import type { ConfigService } from "@nestjs/config";
import { ClamAvScannerService } from "../src/modules/support-safety/clamav-scanner.service";

async function fakeClamAv(response:string):Promise<"clean"|"infected">{
  const server=createServer(socket=>socket.once("data",()=>socket.write(response+"\0")));
  await new Promise<void>((resolve,reject)=>{
    server.once("error",reject);
    server.listen(0,"127.0.0.1",()=>resolve());
  });
  const port=(server.address() as AddressInfo).port;
  const config={get:(key:string,fallback?:number|string)=>key==="CLAMAV_HOST"?"127.0.0.1":key==="CLAMAV_PORT"?port:fallback} as unknown as ConfigService;
  try{return await new ClamAvScannerService(config).scan(Buffer.from("safe test bytes"));}
  finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
}

test("ClamAV INSTREAM response marks clean content",async()=>{
  assert.equal(await fakeClamAv("stream: OK"),"clean");
});

test("ClamAV INSTREAM response marks infected content",async()=>{
  assert.equal(await fakeClamAv("stream: Eicar-Test-Signature FOUND"),"infected");
});

test("scanner fails closed when ClamAV is not configured",()=>{
  const config={get:(_key:string,fallback?:number|string)=>fallback} as unknown as ConfigService;
  assert.throws(()=>new ClamAvScannerService(config).scan(Buffer.from("test")),(error:unknown)=>typeof error==="object"&&error!==null&&"response" in error&&(error as {response?:{code?:string}}).response?.code==="EVIDENCE_SCANNER_NOT_CONFIGURED");
});
