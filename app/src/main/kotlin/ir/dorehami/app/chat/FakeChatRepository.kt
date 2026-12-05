package ir.dorehami.app.chat

/** دادهٔ نمونه در حافظه، فقط برای توسعهٔ رابط کاربری؛ با بستن اپ از بین می‌رود. */
class FakeChatRepository : ChatRepository {
    private val now=System.currentTimeMillis()
    private val data=mutableMapOf(
        "1" to mutableListOf(
            Message("1-1","1","سلام، به دورهمی خوش آمدید!",false,now-3_600_000,MessageStatus.READ),
            Message("1-2","1","ممنون، نسخهٔ آزمایشی چت آماده است؟",true,now-3_000_000,MessageStatus.READ),
        ),
        "2" to mutableListOf(
            Message("2-1","2","امشب دورهمی داریم؟",false,now-7_200_000,MessageStatus.READ),
        ),
    )
    private val conversations=listOf(
        Conversation("1","تیم دورهمی (نمونه)","ممنون، نسخهٔ آزمایشی چت آماده است؟",now-3_000_000,kind=ConversationKind.GROUP),
        Conversation("2","دوست نمونه","امشب دورهمی داریم؟",now-7_200_000,kind=ConversationKind.DIRECT),
    )

    override suspend fun conversations():List<Conversation> = conversations.sortedByDescending { it.timeMillis }
    override suspend fun messages(conversationId:String):List<Message> = data[conversationId].orEmpty().toList()

    override suspend fun send(conversationId:String,text:String):Message {
        val message=Message("$conversationId-${System.nanoTime()}",conversationId,text,true,System.currentTimeMillis())
        data.getOrPut(conversationId){mutableListOf()}.add(message)
        return message
    }
}
