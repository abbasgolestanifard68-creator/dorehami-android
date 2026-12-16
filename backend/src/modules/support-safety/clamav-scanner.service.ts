import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createConnection } from "node:net";

@Injectable()
export class ClamAvScannerService {
  constructor(private readonly config:ConfigService){}

  scan(bytes:Buffer):Promise<"clean"|"infected">{
    const host=this.config.get<string>("CLAMAV_HOST");
    const port=this.config.get<number>("CLAMAV_PORT",3310)!;
    if(!host) throw new ServiceUnavailableException({code:"EVIDENCE_SCANNER_NOT_CONFIGURED"});
    if(bytes.length>10*1024*1024) throw new ServiceUnavailableException({code:"EVIDENCE_OBJECT_TOO_LARGE"});
    return new Promise((resolve,reject)=>{
      const socket=createConnection({host,port});
      let response=Buffer.alloc(0);
      let settled=false;
      const finish=(error?:Error,result?:"clean"|"infected")=>{
        if(settled)return;
        settled=true;
        socket.destroy();
        if(error)reject(error);
        else resolve(result!);
      };
      socket.setTimeout(20_000,()=>finish(new Error("ClamAV scan timed out")));
      socket.on("error",error=>finish(error));
      socket.on("close",()=>{if(!settled)finish(new Error("ClamAV closed the scan connection early"));});
      socket.on("connect",()=>{
        socket.write(Buffer.from("zINSTREAM\0","ascii"));
        for(let offset=0;offset<bytes.length;offset+=64*1024){
          const chunk=bytes.subarray(offset,Math.min(offset+64*1024,bytes.length));
          const length=Buffer.alloc(4);
          length.writeUInt32BE(chunk.length,0);
          socket.write(length);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
      });
      socket.on("data",chunk=>{
        response=Buffer.concat([response,chunk]);
        if(response.length>2048){finish(new Error("ClamAV response exceeded the protocol limit"));return;}
        if(!response.includes(0))return;
        const result=response.toString("utf8");
        if(result.includes("FOUND")) finish(undefined,"infected");
        else if(result.includes("OK")) finish(undefined,"clean");
        else finish(new Error("ClamAV returned an unrecognized response"));
      });
    });
  }
}
