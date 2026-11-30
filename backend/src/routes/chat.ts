import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { fail, isUuid, type Deps } from '../http';

const searchSchema = z.object({ q: z.string().trim().min(3).max(20) });
const startSchema = z.object({ userId: z.string() });
const sendSchema = z.object({ text: z.string().trim().min(1).max(4000) });
const pageSchema = z.object({
  before: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
const blockSchema = z.object({ userId: z.string() });
const deviceSchema = z.object({ platform: z.enum(['android', 'ios']), token: z.string().min(1).max(4096) });

interface MessageRow {
  id: string;
  text: string;
  sender_id: string;
  created_at: Date;
}

function messageDto(row: MessageRow, uid: string, otherReadAt: Date | null) {
  const mine = row.sender_id === uid;
  const read = mine && otherReadAt !== null && row.created_at.getTime() <= otherReadAt.getTime();
  return { id: row.id, text: row.text, mine, createdAt: row.created_at.getTime(), status: read ? 'read' : 'sent' };
}

async function getConversation(pool: Pool, convId: string, uid: string): Promise<{ id: string; other: string } | null> {
  if (!isUuid(convId)) return null;
  const r = await pool.query('select user_a, user_b from conversations where id = $1', [convId]);
  const row = r.rows[0] as { user_a: string; user_b: string } | undefined;
  if (!row || (row.user_a !== uid && row.user_b !== uid)) return null;
  return { id: convId, other: row.user_a === uid ? row.user_b : row.user_a };
}

async function isBlocked(pool: Pool, a: string, b: string): Promise<boolean> {
  const r = await pool.query('select 1 from blocks where (blocker = $1 and blocked = $2) or (blocker = $2 and blocked = $1) limit 1', [a, b]);
  return (r.rowCount ?? 0) > 0;
}

const CONVERSATION_SELECT = `
  select c.id, c.created_at,
         u.id as other_id, u.first_name, u.last_name,
         lm.text as last_text, lm.created_at as last_at,
         (select count(*) from messages m
            where m.conversation_id = c.id and m.sender_id <> $1
              and m.created_at > coalesce(r.last_read_at, 'epoch'::timestamptz)) as unread
  from conversations c
  join users u on u.id = case when c.user_a = $1 then c.user_b else c.user_a end
  left join conversation_reads r on r.conversation_id = c.id and r.user_id = $1
  left join lateral (
    select text, created_at from messages where conversation_id = c.id order by created_at desc, id desc limit 1
  ) lm on true
  where (c.user_a = $1 or c.user_b = $1)`;

interface ConversationRow {
  id: string;
  created_at: Date;
  other_id: string;
  first_name: string;
  last_name: string;
  last_text: string | null;
  last_at: Date | null;
  unread: string;
}

function conversationDto(row: ConversationRow) {
  return {
    id: row.id,
    title: `${row.first_name} ${row.last_name}`.trim(),
    otherUserId: row.other_id,
    lastMessage: row.last_text ?? '',
    lastMessageAt: (row.last_at ?? row.created_at).getTime(),
    unread: Number(row.unread),
  };
}

export function registerChatRoutes(app: FastifyInstance, { pool, auth }: Deps): void {
  // Discovery is by username prefix only; phone numbers are never searchable.
  app.get('/users/search', { preHandler: auth }, async (req) => {
    const { q } = searchSchema.parse(req.query);
    const prefix = q.toLowerCase().replace(/[\\%_]/g, (m) => '\\' + m);
    const r = await pool.query(
      `select id, username, first_name, last_name from users
       where username like $1 || '%' escape '\\' and id <> $2
         and not exists (select 1 from blocks b where (b.blocker = $2 and b.blocked = users.id) or (b.blocker = users.id and b.blocked = $2))
       order by username limit 20`,
      [prefix, req.userId],
    );
    return {
      users: r.rows.map((u: { id: string; username: string; first_name: string; last_name: string }) => ({
        id: u.id,
        username: u.username,
        displayName: `${u.first_name} ${u.last_name}`.trim(),
      })),
    };
  });

  app.post('/conversations', { preHandler: auth }, async (req, reply) => {
    const { userId: other } = startSchema.parse(req.body);
    const uid = req.userId as string;
    if (!isUuid(other) || other === uid) return fail(reply, 400, 'validation_error', 'کاربر مقصد نامعتبر است.');
    const exists = await pool.query('select 1 from users where id = $1', [other]);
    if (!exists.rowCount) return fail(reply, 404, 'not_found', 'کاربر یافت نشد.');
    if (await isBlocked(pool, uid, other)) return fail(reply, 403, 'blocked', 'امکان شروع گفتگو وجود ندارد.');
    const [a, b] = uid < other ? [uid, other] : [other, uid];
    await pool.query('insert into conversations (user_a, user_b) values ($1, $2) on conflict (user_a, user_b) do nothing', [a, b]);
    const r = await pool.query(`${CONVERSATION_SELECT} and c.user_a = $2 and c.user_b = $3`, [uid, a, b]);
    return { conversation: conversationDto(r.rows[0] as ConversationRow) };
  });

  app.get('/conversations', { preHandler: auth }, async (req) => {
    const r = await pool.query(`${CONVERSATION_SELECT} order by coalesce(lm.created_at, c.created_at) desc`, [req.userId]);
    return { conversations: (r.rows as ConversationRow[]).map(conversationDto) };
  });

  // Oldest-to-newest within a page; `nextBefore` is the id to pass as `before` to load older messages.
  app.get('/conversations/:id/messages', { preHandler: auth }, async (req, reply) => {
    const uid = req.userId as string;
    const conv = await getConversation(pool, (req.params as { id: string }).id, uid);
    if (!conv) return fail(reply, 404, 'not_found', 'گفتگو یافت نشد.');
    const { before, limit } = pageSchema.parse(req.query);
    if (before !== undefined && !isUuid(before)) return fail(reply, 400, 'validation_error', 'مقدار before نامعتبر است.');
    const r = await pool.query(
      `select m.id, m.text, m.sender_id, m.created_at from messages m
       where m.conversation_id = $1
         and ($2::uuid is null or (m.created_at, m.id) < (select created_at, id from messages where id = $2::uuid and conversation_id = $1))
       order by m.created_at desc, m.id desc limit $3`,
      [conv.id, before ?? null, limit + 1],
    );
    const rows = r.rows as MessageRow[];
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const readRow = await pool.query('select last_read_at from conversation_reads where conversation_id = $1 and user_id = $2', [conv.id, conv.other]);
    const otherReadAt = (readRow.rows[0]?.last_read_at as Date | undefined) ?? null;
    const oldest = page[page.length - 1];
    return {
      messages: page.reverse().map((m) => messageDto(m, uid, otherReadAt)),
      nextBefore: hasMore && oldest ? oldest.id : null,
    };
  });

  app.post('/conversations/:id/messages', { preHandler: auth, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const uid = req.userId as string;
    const conv = await getConversation(pool, (req.params as { id: string }).id, uid);
    if (!conv) return fail(reply, 404, 'not_found', 'گفتگو یافت نشد.');
    const { text } = sendSchema.parse(req.body);
    if (await isBlocked(pool, uid, conv.other)) return fail(reply, 403, 'blocked', 'ارسال پیام ممکن نیست.');
    const r = await pool.query(
      'insert into messages (conversation_id, sender_id, text) values ($1, $2, $3) returning id, text, sender_id, created_at',
      [conv.id, uid, text],
    );
    return { message: messageDto(r.rows[0] as MessageRow, uid, null) };
  });

  app.post('/conversations/:id/read', { preHandler: auth }, async (req, reply) => {
    const uid = req.userId as string;
    const conv = await getConversation(pool, (req.params as { id: string }).id, uid);
    if (!conv) return fail(reply, 404, 'not_found', 'گفتگو یافت نشد.');
    await pool.query(
      `insert into conversation_reads (conversation_id, user_id, last_read_at) values ($1, $2, now())
       on conflict (conversation_id, user_id) do update set last_read_at = now()`,
      [conv.id, uid],
    );
    return reply.code(204).send();
  });

  app.post('/blocks', { preHandler: auth }, async (req, reply) => {
    const { userId: target } = blockSchema.parse(req.body);
    const uid = req.userId as string;
    if (!isUuid(target) || target === uid) return fail(reply, 400, 'validation_error', 'کاربر مقصد نامعتبر است.');
    try {
      await pool.query('insert into blocks (blocker, blocked) values ($1, $2) on conflict do nothing', [uid, target]);
    } catch (e) {
      if ((e as { code?: string }).code === '23503') return fail(reply, 404, 'not_found', 'کاربر یافت نشد.');
      throw e;
    }
    return reply.code(204).send();
  });

  app.delete('/blocks/:userId', { preHandler: auth }, async (req, reply) => {
    const target = (req.params as { userId: string }).userId;
    if (!isUuid(target)) return fail(reply, 400, 'validation_error', 'کاربر مقصد نامعتبر است.');
    await pool.query('delete from blocks where blocker = $1 and blocked = $2', [req.userId, target]);
    return reply.code(204).send();
  });

  // Stores the push token (FCM/APNs). Sending pushes is not implemented yet.
  app.post('/devices', { preHandler: auth }, async (req, reply) => {
    const { platform, token } = deviceSchema.parse(req.body);
    await pool.query(
      `insert into devices (token, user_id, platform) values ($1, $2, $3)
       on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now()`,
      [token, req.userId, platform],
    );
    return reply.code(204).send();
  });
}
