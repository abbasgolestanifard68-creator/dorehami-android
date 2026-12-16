import {
  ForbiddenException, Injectable, NotFoundException, BadRequestException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import { ReportEvidenceStorageService } from "./report-evidence-storage.service";
import { randomUUID } from "node:crypto";

type TicketCategory = "account" | "technical" | "privacy" | "billing" | "safety" | "other";
type ReportCategory = "harassment" | "threats" | "insults" | "impersonation" | "inappropriate_content" | "spam" | "other";
type StaffRole = "support_agent" | "moderator" | "owner";

@Injectable()
export class SupportSafetyService {
  constructor(private readonly db: DatabaseService, private readonly evidenceStorage: ReportEvidenceStorageService) {}

  async createTicket(userId: string, input: {subject:string;category:TicketCategory;body:string}) {
    return this.db.transaction(async client => {
      const ticket = await client.query(
        "INSERT INTO support_tickets(user_id,subject,category) VALUES($1,$2,$3) RETURNING id,subject,category,status,priority,created_at,updated_at",
        [userId,input.subject.trim(),input.category],
      );
      const row = ticket.rows[0];
      const message = await client.query(
        "INSERT INTO support_ticket_messages(ticket_id,author_user_id,author_role,body) VALUES($1,$2,'user',$3) RETURNING id,body,created_at",
        [row.id,userId,input.body.trim()],
      );
      return {...row,messages:message.rows};
    });
  }

  async listMyTickets(userId: string) {
    const result = await this.db.transaction(client => client.query(
      "SELECT id,subject,category,status,priority,created_at,updated_at FROM support_tickets WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 100",
      [userId],
    ));
    return result.rows;
  }

  async getMyTicket(userId: string, ticketId: string) {
    const result = await this.db.transaction(client => client.query(
      "SELECT t.id,t.subject,t.category,t.status,t.priority,t.created_at,t.updated_at,m.id AS message_id,m.author_role,m.body,m.created_at AS message_created_at FROM support_tickets t LEFT JOIN support_ticket_messages m ON m.ticket_id=t.id WHERE t.id=$1 AND t.user_id=$2 ORDER BY m.created_at",
      [ticketId,userId],
    ));
    if (!result.rows.length) throw new NotFoundException({code:"TICKET_NOT_FOUND"});
    const first=result.rows[0];
    return {id:first.id,subject:first.subject,category:first.category,status:first.status,priority:first.priority,createdAt:first.created_at,updatedAt:first.updated_at,messages:result.rows.filter(r=>r.message_id).map(r=>({id:r.message_id,authorRole:r.author_role,body:r.body,createdAt:r.message_created_at}))};
  }

  async replyToMyTicket(userId: string, ticketId: string, body: string) {
    return this.db.transaction(async client => {
      const owned=await client.query("SELECT id,status FROM support_tickets WHERE id=$1 AND user_id=$2 FOR UPDATE",[ticketId,userId]);
      if(!owned.rowCount) throw new NotFoundException({code:"TICKET_NOT_FOUND"});
      if(["resolved","closed"].includes(owned.rows[0].status)) throw new BadRequestException({code:"TICKET_CLOSED"});
      const message=await client.query("INSERT INTO support_ticket_messages(ticket_id,author_user_id,author_role,body) VALUES($1,$2,'user',$3) RETURNING id,body,created_at",[ticketId,userId,body.trim()]);
      await client.query("UPDATE support_tickets SET status='open',updated_at=now() WHERE id=$1",[ticketId]);
      return message.rows[0];
    });
  }

  async createReport(reporterId:string,input:{reportedUsername:string;category:ReportCategory;description:string}) {
    return this.db.transaction(async client=>{
      const target=await client.query("SELECT id FROM users WHERE lower(username)=lower($1) AND status='active'",[input.reportedUsername.trim()]);
      if(!target.rowCount) throw new NotFoundException({code:"REPORTED_USER_NOT_FOUND"});
      if(reporterId===target.rows[0].id) throw new BadRequestException({code:"SELF_REPORT_NOT_ALLOWED"});
      const result=await client.query(
        "INSERT INTO user_reports(reporter_user_id,reported_user_id,category,description,evidence_reference) VALUES($1,$2,$3,$4,NULL) RETURNING id,status,created_at",
        [reporterId,target.rows[0].id,input.category,input.description.trim()],
      );
      return result.rows[0];
    });
  }


  async createEvidenceUpload(userId:string,reportId:string,input:{contentType:string;sizeBytes:number}) {
    const allowed=["image/jpeg","image/png","image/webp","application/pdf"];
    if(!allowed.includes(input.contentType) || !Number.isInteger(input.sizeBytes) || input.sizeBytes<1 || input.sizeBytes>10*1024*1024) throw new BadRequestException({code:"INVALID_EVIDENCE_FILE"});
    return this.db.transaction(async client=>{
      const report=await client.query("SELECT id FROM user_reports WHERE id=$1 AND reporter_user_id=$2 FOR UPDATE",[reportId,userId]);
      if(!report.rowCount) throw new NotFoundException({code:"REPORT_NOT_FOUND"});
      const count=await client.query("SELECT count(*)::int AS count FROM report_evidence WHERE report_id=$1 AND created_at>now()-interval '24 hours'",[reportId]);
      if(count.rows[0].count>=5) throw new BadRequestException({code:"EVIDENCE_UPLOAD_LIMIT_REACHED",message:"حداکثر ۵ مدرک در ۲۴ ساعت برای هر گزارش مجاز است."});
      const evidenceId=randomUUID();
      const objectKey="quarantine/"+userId+"/"+evidenceId;
      const upload=this.evidenceStorage.createUploadUrl(objectKey,input.contentType,input.sizeBytes);
      await client.query(
        "INSERT INTO report_evidence(id,report_id,uploader_user_id,object_key,content_type,expected_size_bytes,status,expires_at) VALUES($1,$2,$3,$4,$5,$6,'upload_pending',now()+interval '10 minutes')",
        [evidenceId,reportId,userId,objectKey,input.contentType,input.sizeBytes],
      );
      return {evidenceId,method:"PUT",uploadUrl:upload.url,headers:upload.headers,expiresInSeconds:upload.expiresInSeconds,warning:"The file remains private and quarantined until malware scanning is completed."};
    });
  }

  async completeEvidenceUpload(userId:string,reportId:string,evidenceId:string) {
    const found=await this.db.transaction(client=>client.query(
      "SELECT id,object_key,content_type,expected_size_bytes,status,expires_at FROM report_evidence WHERE id=$1 AND report_id=$2 AND uploader_user_id=$3",
      [evidenceId,reportId,userId],
    ));
    if(!found.rowCount) throw new NotFoundException({code:"EVIDENCE_NOT_FOUND"});
    const row=found.rows[0];
    if(row.status!=="upload_pending" || new Date(row.expires_at).getTime()<=Date.now()) throw new BadRequestException({code:"EVIDENCE_UPLOAD_EXPIRED_OR_ALREADY_COMPLETED"});
    const actual=await this.evidenceStorage.headObject(row.object_key);
    if(actual.sizeBytes!==Number(row.expected_size_bytes) || actual.contentType!==row.content_type) {
      await this.db.transaction(client=>client.query("UPDATE report_evidence SET status='rejected' WHERE id=$1 AND status='upload_pending'",[evidenceId]));
      throw new BadRequestException({code:"EVIDENCE_FILE_MISMATCH"});
    }
    const updated=await this.db.transaction(client=>client.query(
      "UPDATE report_evidence SET status='pending_scan',uploaded_at=now(),object_version_id=$3 WHERE id=$1 AND uploader_user_id=$2 AND status='upload_pending' AND expires_at>now() RETURNING id,status,uploaded_at",
      [evidenceId,userId,actual.versionId],
    ));
    if(!updated.rowCount) throw new BadRequestException({code:"EVIDENCE_UPLOAD_EXPIRED_OR_ALREADY_COMPLETED"});
    return {...updated.rows[0],message:"مدرک دریافت شد و تا پایان بررسی امنیتی در قرنطینه باقی می‌ماند."};
  }

  async listMyReports(userId:string) {
    const result=await this.db.transaction(client=>client.query(
      "SELECT r.id,r.category,r.status,r.created_at,r.reviewed_at,d.id AS decision_id,d.outcome AS decision_outcome,d.reason AS decision_reason,d.restriction_until FROM user_reports r LEFT JOIN moderation_decisions d ON d.report_id=r.id WHERE r.reporter_user_id=$1 ORDER BY r.created_at DESC LIMIT 100",[userId],
    ));
    return result.rows;
  }

  async listMyDecisions(userId:string) {
    const result=await this.db.transaction(client=>client.query(
      "SELECT d.id AS decision_id,d.outcome,d.reason,d.confirmed_violation_count,d.restriction_until,r.category,r.reviewed_at FROM moderation_decisions d JOIN user_reports r ON r.id=d.report_id WHERE r.reported_user_id=$1 AND d.outcome='confirmed' AND NOT EXISTS (SELECT 1 FROM moderation_appeals a WHERE a.decision_id=d.id AND a.status='overturned') ORDER BY d.created_at DESC LIMIT 100",
      [userId],
    ));
    return result.rows;
  }

  private async requireStaff(userId:string,roles:StaffRole[]) {
    const result=await this.db.transaction(client=>client.query(
      "SELECT role FROM support_staff WHERE user_id=$1 AND active=true",[userId],
    ));
    const role=result.rows[0]?.role as StaffRole|undefined;
    if(!role || !roles.includes(role)) throw new ForbiddenException({code:"STAFF_ACCESS_REQUIRED"});
    return role;
  }

  async staffCapabilities(staffId:string) {
    const role=await this.requireStaff(staffId,["support_agent","moderator","owner"]);
    return {
      role,
      canReplyToSupport:true,
      canSendModerationNotices:true,
      canReviewReports:role==="moderator"||role==="owner",
      canReviewAppeals:role==="moderator"||role==="owner",
      canManageStaff:role==="owner",
    };
  }

  async staffTicketQueue(staffId:string) {
    await this.requireStaff(staffId,["support_agent","moderator","owner"]);
    const result=await this.db.transaction(client=>client.query(
      "SELECT t.id,t.user_id,u.username,t.subject,t.category,t.status,t.priority,t.created_at,t.updated_at,(SELECT body FROM support_ticket_messages m WHERE m.ticket_id=t.id ORDER BY created_at DESC LIMIT 1) AS last_message FROM support_tickets t JOIN users u ON u.id=t.user_id WHERE t.status NOT IN ('closed','resolved') ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,t.updated_at ASC LIMIT 200",
    ));
    return result.rows;
  }

  async staffReply(staffId:string,ticketId:string,body:string,status?:"open"|"in_progress"|"waiting_user"|"resolved"|"closed") {
    await this.requireStaff(staffId,["support_agent","moderator","owner"]);
    return this.db.transaction(async client=>{
      const ticket=await client.query("SELECT id FROM support_tickets WHERE id=$1 FOR UPDATE",[ticketId]);
      if(!ticket.rowCount) throw new NotFoundException({code:"TICKET_NOT_FOUND"});
      const message=await client.query("INSERT INTO support_ticket_messages(ticket_id,author_user_id,author_role,body) VALUES($1,$2,'staff',$3) RETURNING id,body,created_at",[ticketId,staffId,body.trim()]);
      await client.query("UPDATE support_tickets SET status=COALESCE($2,status),updated_at=now() WHERE id=$1",[ticketId,status??null]);
      return message.rows[0];
    });
  }

  async reportQueue(staffId:string) {
    const role=await this.requireStaff(staffId,["support_agent","moderator","owner"]);
    const result=await this.db.transaction(client=>client.query(
      "SELECT r.id,r.reporter_user_id,reporter.username AS reporter_username,r.reported_user_id,target.username AS reported_username,r.category,r.description,r.evidence_reference,r.status,r.created_at,COALESCE((SELECT json_agg(json_build_object('id',e.id,'status',e.status,'contentType',e.content_type,'sizeBytes',e.expected_size_bytes,'uploadedAt',e.uploaded_at) ORDER BY e.created_at) FROM report_evidence e WHERE e.report_id=r.id),'[]'::json) AS evidence_files,(SELECT count(*)::int FROM moderation_decisions d WHERE d.report_id<>r.id AND d.outcome='confirmed' AND EXISTS (SELECT 1 FROM user_reports oldr WHERE oldr.id=d.report_id AND oldr.reported_user_id=r.reported_user_id) AND NOT EXISTS (SELECT 1 FROM moderation_appeals a WHERE a.decision_id=d.id AND a.status='overturned')) AS prior_confirmed_violations FROM user_reports r JOIN users reporter ON reporter.id=r.reporter_user_id JOIN users target ON target.id=r.reported_user_id WHERE (($1='support_agent' AND r.status='confirmed' AND r.reviewed_at>now()-interval '30 days') OR ($1 IN ('moderator','owner') AND (r.status IN ('pending','under_review') OR (r.status='confirmed' AND r.reviewed_at>now()-interval '30 days')))) ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'under_review' THEN 1 ELSE 2 END,r.created_at ASC LIMIT 200",
      [role],
    ));
    return result.rows;
  }

  async decideReport(staffId:string,reportId:string,input:{outcome:"confirmed"|"dismissed";reason:string;restrictionHours?:number}) {
    await this.requireStaff(staffId,["moderator","owner"]);
    return this.db.transaction(async client=>{
      const report=await client.query("SELECT id,reported_user_id,status FROM user_reports WHERE id=$1 FOR UPDATE",[reportId]);
      if(!report.rowCount) throw new NotFoundException({code:"REPORT_NOT_FOUND"});
      if(report.rows[0].status==="confirmed"||report.rows[0].status==="dismissed") throw new BadRequestException({code:"REPORT_ALREADY_REVIEWED"});
      let confirmedCount=0;
      let restrictionUntil:string|null=null;
      if(input.outcome==="confirmed") {
        // Serialize confirmations per target account so concurrent reviews cannot both
        // observe the same prior count and bypass the third-confirmed-violation threshold.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))",[report.rows[0].reported_user_id]);
        const count=await client.query("SELECT count(*)::int AS count FROM moderation_decisions d JOIN user_reports r ON r.id=d.report_id WHERE r.reported_user_id=$1 AND d.outcome='confirmed' AND NOT EXISTS (SELECT 1 FROM moderation_appeals a WHERE a.decision_id=d.id AND a.status='overturned')",[report.rows[0].reported_user_id]);
        confirmedCount=count.rows[0].count+1;
        if(confirmedCount>=3) {
          const hours=input.restrictionHours;
          if(!hours || hours<1 || hours>720) throw new BadRequestException({code:"RESTRICTION_DURATION_REQUIRED",message:"For the third or later confirmed violation, choose a restriction duration between 1 and 720 hours."});
          const restriction=await client.query(
            "INSERT INTO user_safety_restrictions(user_id,source_report_id,restriction_type,reason,ends_at,imposed_by) VALUES($1,$5,'sending_messages',$2,now()+($3::text||' hours')::interval,$4) RETURNING ends_at",
            [report.rows[0].reported_user_id,input.reason.trim().slice(0,500),hours,staffId,reportId],
          );
          restrictionUntil=restriction.rows[0].ends_at;
        }
      }
      await client.query("UPDATE user_reports SET status=$2,reviewed_at=now(),reviewed_by=$3 WHERE id=$1",[reportId,input.outcome,staffId]);
      const decision=await client.query(
        "INSERT INTO moderation_decisions(report_id,moderator_user_id,outcome,reason,confirmed_violation_count,restriction_until) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,outcome,confirmed_violation_count,restriction_until,created_at",
        [reportId,staffId,input.outcome,input.reason.trim(),confirmedCount,restrictionUntil],
      );
      return decision.rows[0];
    });
  }


  async staffNoticeTemplates(staffId:string) {
    await this.requireStaff(staffId,["support_agent","moderator","owner"]);
    const result=await this.db.transaction(client=>client.query(
      "SELECT code,title,body,severity FROM moderation_notice_templates WHERE active=true ORDER BY CASE severity WHEN 'reminder' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,title",
    ));
    return result.rows;
  }

  async sendModerationNotice(staffId:string,reportId:string,templateCode:string) {
    await this.requireStaff(staffId,["support_agent","moderator","owner"]);
    return this.db.transaction(async client=>{
      const report=await client.query(
        "SELECT id,reported_user_id,status FROM user_reports WHERE id=$1 FOR UPDATE",[reportId],
      );
      if(!report.rowCount) throw new NotFoundException({code:"REPORT_NOT_FOUND"});
      if(report.rows[0].status!=="confirmed") throw new BadRequestException({code:"NOTICE_REQUIRES_CONFIRMED_REPORT",message:"A warning can only be sent for a confirmed report."});
      const template=await client.query(
        "SELECT code,title,body FROM moderation_notice_templates WHERE code=$1 AND active=true",[templateCode],
      );
      if(!template.rowCount) throw new NotFoundException({code:"NOTICE_TEMPLATE_NOT_FOUND"});
      const result=await client.query(
        "INSERT INTO moderation_user_notices(user_id,report_id,template_code,title_snapshot,body_snapshot,sent_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,title_snapshot AS title,body_snapshot AS body,sent_at",
        [report.rows[0].reported_user_id,reportId,templateCode,template.rows[0].title,template.rows[0].body,staffId],
      );
      return result.rows[0];
    });
  }

  async listMyModerationNotices(userId:string) {
    const result=await this.db.transaction(client=>client.query(
      "SELECT id,report_id,title_snapshot AS title,body_snapshot AS body,sent_at,read_at FROM moderation_user_notices WHERE user_id=$1 ORDER BY sent_at DESC LIMIT 100",
      [userId],
    ));
    return result.rows;
  }

  async appeal(userId:string,decisionId:string,explanation:string) {
    return this.db.transaction(async client=>{
      const decision=await client.query(
        "SELECT d.id,r.reported_user_id FROM moderation_decisions d JOIN user_reports r ON r.id=d.report_id WHERE d.id=$1 AND d.outcome='confirmed' AND NOT EXISTS (SELECT 1 FROM moderation_appeals a WHERE a.decision_id=d.id AND a.status='overturned')",[decisionId],
      );
      if(!decision.rowCount || decision.rows[0].reported_user_id!==userId) throw new NotFoundException({code:"DECISION_NOT_FOUND"});
      const result=await client.query("INSERT INTO moderation_appeals(decision_id,appellant_user_id,explanation) VALUES($1,$2,$3) ON CONFLICT(decision_id,appellant_user_id) DO NOTHING RETURNING id,status,created_at",[decisionId,userId,explanation.trim()]);
      if(!result.rowCount) throw new BadRequestException({code:"APPEAL_ALREADY_SUBMITTED"});
      return result.rows[0];
    });
  }

  async appealQueue(staffId:string) {
    await this.requireStaff(staffId,["moderator","owner"]);
    const result=await this.db.transaction(client=>client.query("SELECT a.id,a.decision_id,a.appellant_user_id,a.explanation,a.created_at,d.moderator_user_id FROM moderation_appeals a JOIN moderation_decisions d ON d.id=a.decision_id WHERE a.status='pending' ORDER BY a.created_at ASC LIMIT 200"));
    return result.rows;
  }

  async decideAppeal(staffId:string,appealId:string,input:{outcome:"upheld"|"overturned";reason:string}) {
    await this.requireStaff(staffId,["moderator","owner"]);
    return this.db.transaction(async client=>{
      const appeal=await client.query("SELECT a.id,a.decision_id,a.appellant_user_id,d.report_id,d.moderator_user_id,r.reported_user_id FROM moderation_appeals a JOIN moderation_decisions d ON d.id=a.decision_id JOIN user_reports r ON r.id=d.report_id WHERE a.id=$1 AND a.status='pending' FOR UPDATE",[appealId]);
      if(!appeal.rowCount) throw new NotFoundException({code:"APPEAL_NOT_FOUND"});
      if(appeal.rows[0].moderator_user_id===staffId) throw new ForbiddenException({code:"APPEAL_REVIEWER_MUST_DIFFER"});
      if(input.outcome==="overturned") {
        // Serialize overturns with new confirmations so the three-violation count
        // cannot include a decision that is being overturned concurrently.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))",[appeal.rows[0].reported_user_id]);
      }
      await client.query("UPDATE moderation_appeals SET status=$2,reviewed_by=$3,review_reason=$4,reviewed_at=now() WHERE id=$1",[appealId,input.outcome,staffId,input.reason.trim()]);
      if(input.outcome==="overturned") {
        await client.query("UPDATE user_reports SET status='dismissed',reviewed_at=now(),reviewed_by=$2 WHERE id=$1",[appeal.rows[0].report_id,staffId]);
        await client.query("UPDATE user_safety_restrictions SET ends_at=now() WHERE source_report_id=$1 AND ends_at>now()",[appeal.rows[0].report_id]);
      }
      return {id:appealId,status:input.outcome};
    });
  }

  private parseTicketCursor(after?:string):{createdAt:string|null;id:string|null} {
    if(!after) return {createdAt:null,id:null};
    const parts=after.split("|");
    if(parts.length!==2 || Number.isNaN(Date.parse(parts[0])) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parts[1])) {
      throw new BadRequestException({code:"INVALID_STREAM_CURSOR"});
    }
    return {createdAt:parts[0],id:parts[1]};
  }

  async ticketUpdates(userId:string,ticketId:string,after?:string) {
    const cursor=this.parseTicketCursor(after);
    return this.db.transaction(async client=>{
      const ticket=await client.query("SELECT id FROM support_tickets WHERE id=$1 AND user_id=$2",[ticketId,userId]);
      if(!ticket.rowCount) throw new NotFoundException({code:"TICKET_NOT_FOUND"});
      const result=await client.query("SELECT id,author_role,body,created_at FROM support_ticket_messages WHERE ticket_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)>($2::timestamptz,$3::uuid)) ORDER BY created_at,id LIMIT 100",[ticketId,cursor.createdAt,cursor.id]);
      return result.rows;
    });
  }

  async staffTicketUpdates(staffId:string,ticketId:string,after?:string) {
    await this.requireStaff(staffId,["support_agent","moderator","owner"]);
    const cursor=this.parseTicketCursor(after);
    return this.db.transaction(async client=>{
      const ticket=await client.query("SELECT id FROM support_tickets WHERE id=$1",[ticketId]);
      if(!ticket.rowCount) throw new NotFoundException({code:"TICKET_NOT_FOUND"});
      const result=await client.query("SELECT id,author_role,body,created_at FROM support_ticket_messages WHERE ticket_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)>($2::timestamptz,$3::uuid)) ORDER BY created_at,id LIMIT 100",[ticketId,cursor.createdAt,cursor.id]);
      return result.rows;
    });
  }


  async staffEvidenceDownloadUrl(staffId:string,reportId:string,evidenceId:string) {
    await this.requireStaff(staffId,["moderator","owner"]);
    const result=await this.db.transaction(client=>client.query(
      "SELECT object_key,object_version_id,content_type,expected_size_bytes,status FROM report_evidence WHERE id=$1 AND report_id=$2",
      [evidenceId,reportId],
    ));
    if(!result.rowCount) throw new NotFoundException({code:"EVIDENCE_NOT_FOUND"});
    const evidence=result.rows[0];
    if(evidence.status!=="clean") throw new ForbiddenException({code:"EVIDENCE_NOT_CLEARED_FOR_REVIEW"});
    if(!evidence.object_version_id) throw new ForbiddenException({code:"EVIDENCE_VERSION_NOT_PINNED"});
    return {downloadUrl:this.evidenceStorage.createDownloadUrl(evidence.object_key,60,evidence.object_version_id),expiresInSeconds:60,contentType:evidence.content_type,sizeBytes:Number(evidence.expected_size_bytes)};
  }

  async isSendingRestricted(userId:string) {
    const result=await this.db.transaction(client=>client.query(
      "SELECT EXISTS(SELECT 1 FROM user_safety_restrictions WHERE user_id=$1 AND restriction_type='sending_messages' AND starts_at<=now() AND ends_at>now()) AS restricted",[userId],
    ));
    return result.rows[0]?.restricted===true;
  }
}
