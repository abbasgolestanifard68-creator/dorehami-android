import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../database/database.service";
import { ReportEvidenceStorageService } from "./report-evidence-storage.service";
import { ClamAvScannerService } from "./clamav-scanner.service";

export function evidenceMimeMatches(bytes:Buffer,contentType:string):boolean{
  if(contentType==="image/jpeg")return bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  if(contentType==="image/png")return bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
  if(contentType==="image/webp")return bytes.length>=12&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP";
  if(contentType==="application/pdf")return bytes.length>=5&&bytes.toString("ascii",0,5)==="%PDF-";
  return false;
}

@Injectable()
export class ReportEvidenceScanWorker implements OnModuleInit,OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  private running=false;

  constructor(
    private readonly db:DatabaseService,
    private readonly storage:ReportEvidenceStorageService,
    private readonly scanner:ClamAvScannerService,
    @Optional() private readonly config?:ConfigService,
  ){}

  onModuleInit(){
    if(!this.config || !this.config.get<string>("CLAMAV_HOST") || !this.config.get<string>("OBJECT_STORAGE_ENDPOINT") || !this.db.isConfigured)return;
    const intervalMs=this.config.get<number>("EVIDENCE_SCAN_INTERVAL_MS",10_000)!;
    this.timer=setInterval(()=>{void this.processNext().catch(()=>undefined);},intervalMs);
    this.timer.unref();
    void this.processNext().catch(()=>undefined);
  }

  onModuleDestroy(){if(this.timer)clearInterval(this.timer);}

  async processNext():Promise<void>{
    if(this.running)return;
    this.running=true;
    try{
      const claimed=await this.db.transaction(async client=>{
        const result=await client.query(
          "SELECT id,object_key,object_version_id,content_type,expected_size_bytes FROM report_evidence WHERE (status='pending_scan' AND next_scan_at<=now()) OR (status='scanning' AND scanning_started_at<now()-interval '10 minutes') ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED",
        );
        if(!result.rowCount)return null;
        const row=result.rows[0];
        await client.query("UPDATE report_evidence SET status='scanning',scanning_started_at=now() WHERE id=$1",[row.id]);
        return row;
      });
      if(!claimed)return;
      try{
        if(!claimed.object_version_id) throw new Error("Evidence object version was not pinned");
        const bytes=await this.storage.getObjectBytes(claimed.object_key,claimed.object_version_id);
        if(bytes.length!==Number(claimed.expected_size_bytes)){
          await this.db.transaction(client=>client.query(
            "UPDATE report_evidence SET status='rejected',scanned_at=now(),scan_result='size_mismatch',scanning_started_at=NULL,last_scan_error='Uploaded object size changed after verification' WHERE id=$1 AND status='scanning'",
            [claimed.id],
          ));
          return;
        }
        if(!evidenceMimeMatches(bytes,claimed.content_type)){
          await this.db.transaction(client=>client.query(
            "UPDATE report_evidence SET status='rejected',scanned_at=now(),scan_result='type_mismatch',scanning_started_at=NULL,last_scan_error='File signature does not match declared MIME type' WHERE id=$1 AND status='scanning'",
            [claimed.id],
          ));
          return;
        }
        const result=await this.scanner.scan(bytes);
        await this.db.transaction(client=>client.query(
          "UPDATE report_evidence SET status=$2,scanned_at=now(),scan_result=$3,scanning_started_at=NULL,last_scan_error=NULL WHERE id=$1 AND status='scanning'",
          [claimed.id,result==="clean"?"clean":"rejected",result],
        ));
      }catch(error){
        const message=(error instanceof Error?error.message:"Evidence scan failed").slice(0,450);
        await this.db.transaction(client=>client.query(
          "UPDATE report_evidence SET status='pending_scan',scan_attempts=scan_attempts+1,next_scan_at=now()+interval '5 minutes',scanning_started_at=NULL,last_scan_error=$2 WHERE id=$1 AND status='scanning'",
          [claimed.id,message],
        ));
      }
    }finally{this.running=false;}
  }
}
