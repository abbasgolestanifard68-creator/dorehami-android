package ir.dorehami.app.chat

/** دادهٔ نمونه در حافظه، فقط برای توسعهٔ رابط کاربری؛ با بستن اپ از بین می‌رود. */
class FakeChatRepository : ChatRepository {
    private val now = System.currentTimeMillis()
    private val titles = mutableMapOf("1" to "تیم دورهمی (نمونه)", "2" to "دوست نمونه")
    private val groupRoster = mutableMapOf(
        "1" to mutableListOf(
            GroupMember("demo_owner", "owner"),
            GroupMember("demo_admin", "admin"),
            GroupMember("demo_member", "member"),
        ),
    )
    private val data = mutableMapOf(
        "1" to mutableListOf(
            Message("1-1", "1", "سلام، به دورهمی خوش آمدید!", false, now - 3_600_000, MessageStatus.READ),
            Message("1-2", "1", "ممنون، نسخهٔ آزمایشی چت آماده است؟", true, now - 3_000_000, MessageStatus.READ),
        ),
        "2" to mutableListOf(
            Message("2-1", "2", "امشب دورهمی داریم؟", false, now - 7_200_000, MessageStatus.READ),
        ),
    )

    override suspend fun conversations(): List<Conversation> =
        titles.map { (id, title) ->
            val last = data[id].orEmpty().lastOrNull()
            Conversation(id, title, last?.text ?: "", last?.timeMillis ?: 0L, kind = if (id == "1") ConversationKind.GROUP else ConversationKind.DIRECT)
        }.sortedByDescending { it.timeMillis }

    override suspend fun messages(conversationId: String): List<Message> = data[conversationId].orEmpty().toList()

    override suspend fun messagePage(conversationId: String, before: String?, limit: Int): MessagePage {
        val all = data[conversationId].orEmpty()
        val end = if (before == null) all.size else {
            val index = all.indexOfFirst { it.id == before }
            if (index < 0) throw ChatException("نشانگر صفحه‌بندی معتبر نیست.")
            index
        }
        val start = (end - limit.coerceIn(1, 100)).coerceAtLeast(0)
        val page = all.subList(start, end).toList()
        return MessagePage(page, start > 0, if (start > 0) page.firstOrNull()?.id else null)
    }

    override suspend fun markRead(conversationId: String, messageId: String) {
        if (data[conversationId].orEmpty().none { it.id == messageId }) {
            throw ChatException("پیام برای ثبت خوانده‌شدن پیدا نشد.")
        }
    }

    override suspend fun reportMessage(conversationId: String, messageId: String, reasonKey: String, details: String) {
        if (data[conversationId].orEmpty().none { it.id == messageId && !it.mine }) {
            throw ChatException("پیام برای گزارش در دادهٔ آزمایشی پیدا نشد.")
        }
    }

    override suspend fun reportsAgainstMe(): List<ModerationReport> = emptyList()

    override suspend fun myAppeals(): List<ModerationAppeal> = emptyList()

    override suspend fun submitAppeal(reportId: String, reason: String): ModerationAppeal =
        throw ChatException("ثبت اعتراض در حالت آزمایشی در دسترس نیست.")

    override suspend fun groupMembers(conversationId: String): List<GroupMember> =
        groupRoster[conversationId]?.toList() ?: throw ChatException("اعضای این گروه در دادهٔ آزمایشی پیدا نشدند.")

    override suspend fun addGroupMember(conversationId: String, username: String) {
        val members = groupRoster[conversationId] ?: throw ChatException("گروه پیدا نشد.")
        if (members.size >= 100) throw ChatException("ظرفیت گروه تکمیل است.")
        if (members.any { it.username.equals(username, ignoreCase = true) }) throw ChatException("این کاربر عضو گروه است.")
        members.add(GroupMember(username, "member"))
    }

    override suspend fun removeGroupMember(conversationId: String, username: String) {
        val members = groupRoster[conversationId] ?: throw ChatException("گروه پیدا نشد.")
        if (members.none { it.username.equals(username, ignoreCase = true) }) throw ChatException("عضو پیدا نشد.")
        if (members.first { it.username.equals(username, ignoreCase = true) }.role == "owner") throw ChatException("مالک گروه قابل حذف نیست.")
        members.removeAll { it.username.equals(username, ignoreCase = true) }
    }

    override suspend fun leaveGroup(conversationId: String) {
        val members = groupRoster[conversationId] ?: throw ChatException("گروه پیدا نشد.")
        val me = members.firstOrNull { it.username == "demo_member" } ?: throw ChatException("عضویت پیدا نشد.")
        if (me.role == "owner") throw ChatException("ابتدا مالکیت گروه را منتقل کنید.")
        members.remove(me)
    }

    override suspend fun renameGroup(conversationId: String, title: String) {
        if (title.isBlank() || title.length > 80) throw ChatException("عنوان گروه معتبر نیست.")
        if (!titles.containsKey(conversationId)) throw ChatException("گروه پیدا نشد.")
        titles[conversationId] = title.trim()
    }

    override suspend fun transferGroupOwnership(conversationId: String, username: String) {
        val members = groupRoster[conversationId] ?: throw ChatException("گروه پیدا نشد.")
        val oldOwner = members.firstOrNull { it.role == "owner" } ?: throw ChatException("مالک گروه پیدا نشد.")
        val target = members.firstOrNull { it.username.equals(username, ignoreCase = true) } ?: throw ChatException("عضو مقصد پیدا نشد.")
        members[members.indexOf(oldOwner)] = oldOwner.copy(role = "admin")
        members[members.indexOf(target)] = target.copy(role = "owner")
    }

    override suspend fun send(conversationId: String, text: String): Message {
        val m = Message("$conversationId-${System.nanoTime()}", conversationId, text, true, System.currentTimeMillis())
        data.getOrPut(conversationId) { mutableListOf() }.add(m)
        return m
    }
}
