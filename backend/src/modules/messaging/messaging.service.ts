import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";

const URL_PATTERN = /(?:https?:\/\/|ftp:\/\/|www\.)|(?:\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b)|(?:\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b)|(?:\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)/i;
export function containsDisallowedLink(text:string):boolean { return URL_PATTERN.test(text); }

@Injectable()
export class MessagingService {
  constructor(private readonly db:DatabaseService) {}

  async createConversation(userId:string,input:{kind:"direct"|"group";title?:string;usernames:string[]}) {
    const names=[...new Set(input.usernames.map(x=>x.trim().toLowerCase()))];
    if(names.length<1 || names.length>(input.kind==="direct"?1:99)) throw new BadRequestException({code:"INVALID_PARTICIPANTS"});
    if(input.kind==="direct" && input.title) throw new BadRequestException({code:"DIRECT_TITLE_NOT_ALLOWED"});
    return this.db.transaction(async c=>{
      const found=await c.query("SELECT id,lower(username) AS username FROM users WHERE lower(username)=ANY($1::text[]) AND status='active'",[names]);
      if(found.rowCount!==names.length) throw new NotFoundException({code:"PARTICIPANT_NOT_FOUND"});
      const ids=[...new Set([userId,...found.rows.map(r=>r.id)])];
      if(input.kind==="direct" && ids.length!==2) throw new BadRequestException({code:"DIRECT_REQUIRES_ONE_OTHER_USER"});
      if(input.kind==="group" && ids.length<2) throw new BadRequestException({code:"GROUP_REQUIRES_MEMBERS"});
      if(input.kind==="direct") {
        const existing=await c.query("SELECT cm.conversation_id FROM conversation_members cm JOIN conversations cv ON cv.id=cm.conversation_id WHERE cv.kind='direct' AND cm.user_id=ANY($1::uuid[]) GROUP BY cm.conversation_id HAVING count(*)=2 AND (SELECT count(*) FROM conversation_members x WHERE x.conversation_id=cm.conversation_id)=2 LIMIT 1",[ids]);
        if(existing.rowCount) return {id:existing.rows[0].conversation_id,kind:"direct",existing:true};
      }
      const conv=await c.query("INSERT INTO conversations(kind,title,created_by) VALUES($1,$2,$3) RETURNING id,kind,title,created_at",[input.kind,input.title?.trim()||null,userId]);
      for(const id of ids) await c.query("INSERT INTO conversation_members(conversation_id,user_id,role) VALUES($1,$2,$3)",[conv.rows[0].id,id,id===userId?"owner":"member"]);
      return {...conv.rows[0],existing:false};
    });
  }

  async listConversations(userId:string) {
    const r=await this.db.transaction(c=>c.query(
      "SELECT cv.id,cv.kind,COALESCE(cv.title, (SELECT string_agg(u.username, ', ') FROM conversation_members m JOIN users u ON u.id=m.user_id WHERE m.conversation_id=cv.id AND m.user_id<>$1)) AS title, lm.body AS last_message,lm.created_at AS last_message_at,(SELECT count(*)::int FROM chat_messages unread WHERE unread.conversation_id=cv.id AND unread.sender_user_id<>$1 AND unread.created_at>COALESCE(mine.last_read_at,'epoch'::timestamptz) AND (cv.kind<>'group' OR unread.created_at>now()-interval '24 hours')) AS unread FROM conversation_members mine JOIN conversations cv ON cv.id=mine.conversation_id LEFT JOIN LATERAL (SELECT body,created_at FROM chat_messages WHERE conversation_id=cv.id AND (cv.kind<>'group' OR created_at>now()-interval '24 hours') ORDER BY created_at DESC LIMIT 1) lm ON true WHERE mine.user_id=$1 ORDER BY COALESCE(lm.created_at,cv.created_at) DESC LIMIT 100",[userId]));
    return {conversations:r.rows};
  }

  async listMessages(userId:string,conversationId:string,before?:string,limit=50) {
    const r=await this.db.transaction(c=>c.query(
      "SELECT m.id,m.sender_user_id,m.body,m.created_at FROM chat_messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=$1 JOIN conversations cv ON cv.id=m.conversation_id WHERE m.conversation_id=$2 AND (cv.kind<>'group' OR m.created_at>now()-interval '24 hours') AND ($3::timestamptz IS NULL OR m.created_at<$3::timestamptz) ORDER BY m.created_at DESC LIMIT $4",[userId,conversationId,before??null,Math.min(Math.max(limit,1),100)]));
    if(!r.rowCount) {
      const member=await this.db.transaction(c=>c.query("SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2",[conversationId,userId]));
      if(!member.rowCount) throw new NotFoundException({code:"CONVERSATION_NOT_FOUND"});
    }
    await this.db.transaction(c=>c.query("UPDATE conversation_members SET last_read_at=now() WHERE conversation_id=$1 AND user_id=$2",[conversationId,userId]));
    return {messages:r.rows.reverse().map(m=>({id:m.id,text:m.body,mine:m.sender_user_id===userId,createdAt:new Date(m.created_at).getTime(),status:"sent"}))};
  }

  async sendMessage(userId:string,conversationId:string,input:{clientMessageId:string;text:string}) {
    const text=input.text.trim();
    if(!text) throw new BadRequestException({code:"EMPTY_MESSAGE"});
    if(containsDisallowedLink(text)) throw new BadRequestException({code:"LINKS_NOT_ALLOWED"});
    return this.db.transaction(async c=>{
      // Share the moderation decision lock so a newly imposed restriction cannot race a send.
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))",[userId]);
      const restricted=await c.query("SELECT EXISTS(SELECT 1 FROM user_safety_restrictions WHERE user_id=$1 AND restriction_type='sending_messages' AND starts_at<=now() AND ends_at>now()) AS restricted",[userId]);
      if(restricted.rows[0]?.restricted===true) throw new ForbiddenException({code:"MESSAGE_SENDING_RESTRICTED"});
      const member=await c.query("SELECT cv.kind FROM conversations cv JOIN conversation_members cm ON cm.conversation_id=cv.id WHERE cv.id=$1 AND cm.user_id=$2",[conversationId,userId]);
      if(!member.rowCount) throw new NotFoundException({code:"CONVERSATION_NOT_FOUND"});
      const inserted=await c.query("INSERT INTO chat_messages(conversation_id,sender_user_id,client_message_id,body) VALUES($1,$2,$3,$4) ON CONFLICT(conversation_id,sender_user_id,client_message_id) DO UPDATE SET client_message_id=EXCLUDED.client_message_id RETURNING id,sender_user_id,body,created_at",[conversationId,userId,input.clientMessageId,text]);
      await c.query("UPDATE conversations SET updated_at=now() WHERE id=$1",[conversationId]);
      const m=inserted.rows[0];
      return {message:{id:m.id,text:m.body,mine:true,createdAt:new Date(m.created_at).getTime(),status:"sent"}};
    });
  }
}
