import {
  BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards, ValidationPipe, Sse, MessageEvent, Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, Matches } from "class-validator";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { SupportSafetyService } from "./support-safety.service";
import { GroupWordFilterService } from "./group-word-filter.service";
import { CreateBlockedTermDto } from "./dto/create-blocked-term.dto";
import { Observable, interval, from } from "rxjs";
import { concatMap, map, startWith } from "rxjs/operators";

class CreateTicketDto {
  @IsString() @MinLength(3) @MaxLength(120) subject!: string;
  @IsIn(["account","technical","privacy","billing","safety","other"]) category!: "account"|"technical"|"privacy"|"billing"|"safety"|"other";
  @IsString() @MinLength(1) @MaxLength(5000) body!: string;
}
class MessageDto { @IsString() @MinLength(1) @MaxLength(5000) body!: string; }
class CreateReportDto {
  @IsString() @MinLength(3) @MaxLength(32) @Matches(/^[a-zA-Z0-9_.-]+$/) reportedUsername!: string;
  @IsIn(["harassment","threats","insults","impersonation","inappropriate_content","spam","other"]) category!: "harassment"|"threats"|"insults"|"impersonation"|"inappropriate_content"|"spam"|"other";
  @IsString() @MinLength(10) @MaxLength(3000) description!: string;
}
class CreateEvidenceUploadDto {
  @IsIn(["image/jpeg","image/png","image/webp","application/pdf"]) contentType!:string;
  @IsInt() @Min(1) @Max(10485760) sizeBytes!:number;
}
class DecideReportDto {
  @IsIn(["confirmed","dismissed"]) outcome!: "confirmed"|"dismissed";
  @IsString() @MinLength(5) @MaxLength(2000) reason!: string;
  @IsOptional() @IsInt() @Min(1) @Max(720) restrictionHours?: number;
}
class AppealDto { @IsString() @MinLength(10) @MaxLength(3000) explanation!: string; }
class SendModerationNoticeDto { @IsString() @MinLength(3) @MaxLength(40) templateCode!: string; }
class DecideAppealDto {
  @IsIn(["upheld","overturned"]) outcome!: "upheld"|"overturned";
  @IsString() @MinLength(5) @MaxLength(2000) reason!: string;
}
class StaffReplyDto extends MessageDto {
  @IsOptional() @IsIn(["open","in_progress","waiting_user","resolved","closed"]) status?:"open"|"in_progress"|"waiting_user"|"resolved"|"closed";
}

@ApiTags("Support and Safety")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller()
export class SupportSafetyController {
  constructor(private readonly service:SupportSafetyService, private readonly wordFilter:GroupWordFilterService) {}
  private user(req:AuthenticatedRequest){return req.auth!.userId;}

  @Post("support/tickets")
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @ApiOperation({summary:"Create a support ticket and its first message"})
  createTicket(@Req() req:AuthenticatedRequest,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:CreateTicketDto){return this.service.createTicket(this.user(req),body);}
  @Get("support/tickets") listTickets(@Req() req:AuthenticatedRequest){return this.service.listMyTickets(this.user(req));}
  @Get("support/tickets/:id") getTicket(@Req() req:AuthenticatedRequest,@Param("id") id:string){return this.service.getMyTicket(this.user(req),id);}
  @Post("support/tickets/:id/messages") replyTicket(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:MessageDto){return this.service.replyToMyTicket(this.user(req),id,body.body);}


  private streamUpdates(fetch: (after?:string)=>Promise<any[]>, initialAfter?:string): Observable<MessageEvent> {
    if(initialAfter) {
      const parts=initialAfter.split("|");
      if(parts.length!==2 || Number.isNaN(Date.parse(parts[0])) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parts[1])) throw new BadRequestException({code:"INVALID_STREAM_CURSOR"});
    }
    let cursor=initialAfter;
    return interval(2000).pipe(
      startWith(0),
      concatMap(()=>from(fetch(cursor))),
      map(rows=>{
        if(rows.length) cursor=new Date(rows[rows.length-1].created_at).toISOString()+"|"+rows[rows.length-1].id;
        // Empty events keep idle connections alive through common reverse proxies.
        return {data:{messages:rows.map(row=>({id:row.id,authorRole:row.author_role,body:row.body,createdAt:row.created_at}))}};
      }),
    );
  }
  @Sse("support/tickets/:id/stream")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  streamMyTicket(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Query("after") after?:string) {
    return this.streamUpdates(cursor=>this.service.ticketUpdates(this.user(req),id,cursor),after);
  }
  @Sse("staff/support/tickets/:id/stream")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  streamStaffTicket(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Query("after") after?:string) {
    return this.streamUpdates(cursor=>this.service.staffTicketUpdates(this.user(req),id,cursor),after);
  }

  @Post("safety/reports")
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @ApiOperation({summary:"Report another user; submission alone never causes punishment"})
  createReport(@Req() req:AuthenticatedRequest,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:CreateReportDto){return this.service.createReport(this.user(req),body);}


  @Post("safety/reports/:id/evidence/upload-url")
  @Throttle({ default: { limit: 3, ttl: 600_000 } })
  createEvidenceUpload(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:CreateEvidenceUploadDto){
    return this.service.createEvidenceUpload(this.user(req),id,body);
  }
  @Post("safety/reports/:id/evidence/:evidenceId/complete")
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  completeEvidenceUpload(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Param("evidenceId") evidenceId:string){
    return this.service.completeEvidenceUpload(this.user(req),id,evidenceId);
  }

  @Get("safety/reports/mine") myReports(@Req() req:AuthenticatedRequest){return this.service.listMyReports(this.user(req));}
  @Get("safety/notices/mine") myNotices(@Req() req:AuthenticatedRequest){return this.service.listMyModerationNotices(this.user(req));}
  @Get("safety/decisions/mine") myDecisions(@Req() req:AuthenticatedRequest){return this.service.listMyDecisions(this.user(req));}
  @Post("safety/decisions/:id/appeals") appeal(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:AppealDto){return this.service.appeal(this.user(req),id,body.explanation);}

  @Get("staff/moderation/blocked-terms")
  listBlockedTerms(@Req() req:AuthenticatedRequest){return this.wordFilter.listTerms(this.user(req));}

  @Post("staff/moderation/blocked-terms")
  addBlockedTerm(@Req() req:AuthenticatedRequest,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:CreateBlockedTermDto){
    return this.wordFilter.addTerm(this.user(req),body.term);
  }

  @Delete("staff/moderation/blocked-terms/:id")
  deactivateBlockedTerm(@Req() req:AuthenticatedRequest,@Param("id",new ParseUUIDPipe()) id:string){
    return this.wordFilter.deactivateTerm(this.user(req),id);
  }

  @Get("staff/safety/capabilities") staffCapabilities(@Req() req:AuthenticatedRequest){return this.service.staffCapabilities(this.user(req));}
  @Get("staff/support/tickets") staffTickets(@Req() req:AuthenticatedRequest){return this.service.staffTicketQueue(this.user(req));}
  @Post("staff/support/tickets/:id/messages") staffReply(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:StaffReplyDto){return this.service.staffReply(this.user(req),id,body.body,body.status);}
  @Get("staff/safety/notice-templates") noticeTemplates(@Req() req:AuthenticatedRequest){return this.service.staffNoticeTemplates(this.user(req));}
  @Post("staff/safety/reports/:id/notices")
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  sendNotice(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:SendModerationNoticeDto){return this.service.sendModerationNotice(this.user(req),id,body.templateCode);}

  @Get("staff/safety/reports/:reportId/evidence/:evidenceId/download-url")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  staffEvidenceDownloadUrl(@Req() req:AuthenticatedRequest,@Param("reportId") reportId:string,@Param("evidenceId") evidenceId:string){
    return this.service.staffEvidenceDownloadUrl(this.user(req),reportId,evidenceId);
  }

  @Get("staff/safety/reports") reportQueue(@Req() req:AuthenticatedRequest){return this.service.reportQueue(this.user(req));}
  @Patch("staff/safety/reports/:id/decision") decideReport(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:DecideReportDto){return this.service.decideReport(this.user(req),id,body);}
  @Get("staff/safety/appeals") appealQueue(@Req() req:AuthenticatedRequest){return this.service.appealQueue(this.user(req));}
  @Patch("staff/safety/appeals/:id/decision") decideAppeal(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:DecideAppealDto){return this.service.decideAppeal(this.user(req),id,body);}
}
