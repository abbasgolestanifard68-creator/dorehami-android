import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, createHmac } from "node:crypto";

type StorageSettings={endpoint:URL;bucket:string;region:string;accessKey:string;secretKey:string;sessionToken?:string};

function sha256(value:string|Buffer):string{return createHash("sha256").update(value).digest("hex");}
function hmac(key:Buffer|string,value:string):Buffer{return createHmac("sha256",key).update(value).digest();}
function enc(value:string):string{return encodeURIComponent(value).replace(/[!'()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());}
@Injectable()
export class ReportEvidenceStorageService {
  constructor(private readonly config:ConfigService){}

  private settings():StorageSettings{
    const endpointValue=this.config.get<string>("OBJECT_STORAGE_ENDPOINT");
    const bucket=this.config.get<string>("OBJECT_STORAGE_BUCKET");
    const accessKey=this.config.get<string>("OBJECT_STORAGE_ACCESS_KEY");
    const secretKey=this.config.get<string>("OBJECT_STORAGE_SECRET_KEY");
    const region=this.config.get<string>("OBJECT_STORAGE_REGION","us-east-1")!;
    if(!endpointValue||!bucket||!accessKey||!secretKey) throw new ServiceUnavailableException({code:"EVIDENCE_STORAGE_NOT_CONFIGURED",message:"Private evidence storage is not configured."});
    let endpoint:URL;
    try{endpoint=new URL(endpointValue);}catch{throw new ServiceUnavailableException({code:"EVIDENCE_STORAGE_CONFIGURATION_INVALID"});}
    if(endpoint.username||endpoint.password||endpoint.search||endpoint.hash||!["https:","http:"].includes(endpoint.protocol)||
      (this.config.get<string>("NODE_ENV")==="production"&&endpoint.protocol!=="https:")||
      !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/i.test(bucket)){
      throw new ServiceUnavailableException({code:"EVIDENCE_STORAGE_CONFIGURATION_INVALID"});
    }
    return {endpoint,bucket,region,accessKey,secretKey,sessionToken:this.config.get<string>("OBJECT_STORAGE_SESSION_TOKEN")};
  }

  private objectPath(settings:StorageSettings,key:string):string{
    const base=settings.endpoint.pathname.replace(/\/$/,"");
    return base+"/"+enc(settings.bucket)+"/"+key.split("/").map(enc).join("/");
  }

  private signature(settings:StorageSettings,amzDate:string,scope:string,canonicalRequest:string):string{
    const date=amzDate.slice(0,8);
    const kDate=hmac("AWS4"+settings.secretKey,date);
    const kRegion=hmac(kDate,settings.region);
    const kService=hmac(kRegion,"s3");
    const kSigning=hmac(kService,"aws4_request");
    const stringToSign="AWS4-HMAC-SHA256\n"+amzDate+"\n"+scope+"\n"+sha256(canonicalRequest);
    return createHmac("sha256",kSigning).update(stringToSign).digest("hex");
  }

  createUploadUrl(key:string,contentType:string,sizeBytes:number):{url:string;headers:Record<string,string>;expiresInSeconds:number}{
    const s=this.settings();
    const now=new Date();
    const amzDate=now.toISOString().replace(/[:-]|\.\d{3}/g,"");
    const date=amzDate.slice(0,8);
    const scope=date+"/"+s.region+"/s3/aws4_request";
    const path=this.objectPath(s,key);
    const signedHeaders="content-length;content-type;host";
    const params:Record<string,string>={
      "X-Amz-Algorithm":"AWS4-HMAC-SHA256",
      "X-Amz-Credential":s.accessKey+"/"+scope,
      "X-Amz-Date":amzDate,
      "X-Amz-Expires":"300",
      "X-Amz-SignedHeaders":signedHeaders,
    };
    if(s.sessionToken) params["X-Amz-Security-Token"]=s.sessionToken;
    const canonicalQuery=Object.entries(params).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>enc(k)+"="+enc(v)).join("&");
    const canonicalHeaders="content-length:"+sizeBytes+"\ncontent-type:"+contentType+"\nhost:"+s.endpoint.host+"\n";
    const canonicalRequest="PUT\n"+path+"\n"+canonicalQuery+"\n"+canonicalHeaders+signedHeaders+"\nUNSIGNED-PAYLOAD";
    const signature=this.signature(s,amzDate,scope,canonicalRequest);
    const query=canonicalQuery+"&X-Amz-Signature="+signature;
    return {url:s.endpoint.origin+path+"?"+query,headers:{"content-type":contentType,"content-length":String(sizeBytes)},expiresInSeconds:300};
  }


  createDownloadUrl(key:string,expiresInSeconds=60,versionId?:string):string{
    const s=this.settings();
    const expires=Math.min(Math.max(Math.trunc(expiresInSeconds),1),300);
    const now=new Date();
    const amzDate=now.toISOString().replace(/[:-]|\.\d{3}/g,"");
    const date=amzDate.slice(0,8);
    const scope=date+"/"+s.region+"/s3/aws4_request";
    const path=this.objectPath(s,key);
    const params:Record<string,string>={
      "X-Amz-Algorithm":"AWS4-HMAC-SHA256",
      "X-Amz-Credential":s.accessKey+"/"+scope,
      "X-Amz-Date":amzDate,
      "X-Amz-Expires":String(expires),
      "X-Amz-SignedHeaders":"host",
      "response-content-disposition":"attachment",
      "response-cache-control":"private, no-store",
    };
    if(s.sessionToken) params["X-Amz-Security-Token"]=s.sessionToken;
    if(versionId) params["versionId"]=versionId;
    const canonicalQuery=Object.entries(params).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>enc(k)+"="+enc(v)).join("&");
    const canonicalRequest="GET\n"+path+"\n"+canonicalQuery+"\nhost:"+s.endpoint.host+"\n\nhost\nUNSIGNED-PAYLOAD";
    const signature=this.signature(s,amzDate,scope,canonicalRequest);
    return s.endpoint.origin+path+"?"+canonicalQuery+"&X-Amz-Signature="+signature;
  }

  private async isExactObjectVersionAbsent(settings:StorageSettings,key:string,versionId:string):Promise<boolean>{
    const now=new Date();
    const amzDate=now.toISOString().replace(/[:-]|\\.\\d{3}/g,"");
    const date=amzDate.slice(0,8);
    const scope=date+"/"+settings.region+"/s3/aws4_request";
    const path=this.objectPath(settings,key);
    const canonicalQuery="versionId="+enc(versionId);
    const payloadHash=sha256("");
    const headers:Record<string,string>={"x-amz-content-sha256":payloadHash,"x-amz-date":amzDate};
    if(settings.sessionToken) headers["x-amz-security-token"]=settings.sessionToken;
    const signedNames=[...Object.keys(headers),"host"].sort();
    const signedHeaders=signedNames.join(";");
    const canonicalHeaders=signedNames.map(k=>k==="host"?"host:"+settings.endpoint.host+"\\n":k+":"+headers[k].trim()+"\\n").join("");
    const canonicalRequest="HEAD\\n"+path+"\\n"+canonicalQuery+"\\n"+canonicalHeaders+signedHeaders+"\\n"+payloadHash;
    const signature=this.signature(settings,amzDate,scope,canonicalRequest);
    const authorization="AWS4-HMAC-SHA256 Credential="+settings.accessKey+"/"+scope+", SignedHeaders="+signedHeaders+", Signature="+signature;
    const response=await fetch(settings.endpoint.origin+path+"?"+canonicalQuery,{method:"HEAD",headers:{...headers,Authorization:authorization},signal:AbortSignal.timeout(7000),redirect:"error"});
    if(response.status===404) return true;
    if(response.ok) return false;
    throw new ServiceUnavailableException({code:"OBJECT_VERSION_ABSENCE_VERIFY_FAILED",storageStatus:response.status});
  }

  async deleteObjectVersion(key:string,versionId:string):Promise<void>{
    if(!versionId || versionId==="null") throw new ServiceUnavailableException({code:"OBJECT_VERSION_REQUIRED_FOR_DELETE"});
    const s=this.settings();
    const now=new Date();
    const amzDate=now.toISOString().replace(/[:-]|\.\d{3}/g,"");
    const date=amzDate.slice(0,8);
    const scope=date+"/"+s.region+"/s3/aws4_request";
    const path=this.objectPath(s,key);
    const params={"versionId":versionId};
    const canonicalQuery=Object.entries(params).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>enc(k)+"="+enc(v)).join("&");
    const payloadHash=sha256("");
    const headers:Record<string,string>={"x-amz-content-sha256":payloadHash,"x-amz-date":amzDate};
    if(s.sessionToken) headers["x-amz-security-token"]=s.sessionToken;
    const signedNames=[...Object.keys(headers),"host"].sort();
    const signedHeaders=signedNames.join(";");
    const canonicalHeaders=signedNames.map(k=>k==="host"?"host:"+s.endpoint.host+"\n":k+":"+headers[k].trim()+"\n").join("");
    const canonicalRequest="DELETE\n"+path+"\n"+canonicalQuery+"\n"+canonicalHeaders+signedHeaders+"\n"+payloadHash;
    const signature=this.signature(s,amzDate,scope,canonicalRequest);
    const authorization="AWS4-HMAC-SHA256 Credential="+s.accessKey+"/"+scope+", SignedHeaders="+signedHeaders+", Signature="+signature;
    const response=await fetch(s.endpoint.origin+path+"?"+canonicalQuery,{method:"DELETE",headers:{...headers,Authorization:authorization},signal:AbortSignal.timeout(10_000),redirect:"error"});
    if(response.status===404){\n      // A DELETE 404 is ambiguous. Confirm absence of this exact version with a signed HEAD.\n      if(await this.isExactObjectVersionAbsent(s,key,versionId)) return;\n      throw new ServiceUnavailableException({code:"OBJECT_VERSION_DELETE_NOT_CONFIRMED",storageStatus:404});\n    }\n    if(!response.ok) throw new ServiceUnavailableException({code:"OBJECT_VERSION_DELETE_FAILED",storageStatus:response.status});
  }

  async getObjectBytes(key:string,versionId:string):Promise<Buffer>{
    const url=this.createDownloadUrl(key,30,versionId);
    const response=await fetch(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10_000)});
    if(!response.ok) throw new ServiceUnavailableException({code:"EVIDENCE_OBJECT_READ_FAILED",storageStatus:response.status});
    const bytes=Buffer.from(await response.arrayBuffer());
    if(bytes.length>10*1024*1024) throw new ServiceUnavailableException({code:"EVIDENCE_OBJECT_TOO_LARGE"});
    return bytes;
  }

  async headObject(key:string):Promise<{sizeBytes:number;contentType:string;versionId:string}>{
    const s=this.settings();
    const now=new Date();
    const amzDate=now.toISOString().replace(/[:-]|\.\d{3}/g,"");
    const date=amzDate.slice(0,8);
    const scope=date+"/"+s.region+"/s3/aws4_request";
    const path=this.objectPath(s,key);
    const payloadHash=sha256("");
    const headers:Record<string,string>={"x-amz-content-sha256":payloadHash,"x-amz-date":amzDate};
    if(s.sessionToken) headers["x-amz-security-token"]=s.sessionToken;
    const signedNames=[...Object.keys(headers),"host"].sort();
    const signedHeaders=signedNames.join(";");
    const canonicalHeaders=signedNames.map(k=>k==="host"?"host:"+s.endpoint.host+"\n":k+":"+headers[k].trim()+"\n").join("");
    const canonicalRequest="HEAD\n"+path+"\n\n"+canonicalHeaders+signedHeaders+"\n"+payloadHash;
    const stringToSign="AWS4-HMAC-SHA256\n"+amzDate+"\n"+scope+"\n"+sha256(canonicalRequest);
    const kDate=hmac("AWS4"+s.secretKey,date);
    const kRegion=hmac(kDate,s.region);
    const kService=hmac(kRegion,"s3");
    const kSigning=hmac(kService,"aws4_request");
    const signature=createHmac("sha256",kSigning).update(stringToSign).digest("hex");
    const authorization="AWS4-HMAC-SHA256 Credential="+s.accessKey+"/"+scope+", SignedHeaders="+signedHeaders+", Signature="+signature;
    const response=await fetch(s.endpoint.origin+path,{method:"HEAD",headers:{...headers,Authorization:authorization},signal:AbortSignal.timeout(7000)});
    if(response.status===404) throw new ServiceUnavailableException({code:"EVIDENCE_OBJECT_NOT_FOUND"});
    if(!response.ok) throw new ServiceUnavailableException({code:"EVIDENCE_STORAGE_VERIFY_FAILED",storageStatus:response.status});
    const versionId=response.headers.get("x-amz-version-id");
    if(!versionId||versionId==="null") throw new ServiceUnavailableException({code:"EVIDENCE_BUCKET_VERSIONING_REQUIRED"});
    return {sizeBytes:Number(response.headers.get("content-length")||0),contentType:(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase(),versionId};
  }
}
