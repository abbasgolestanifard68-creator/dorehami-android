package ir.dorehami.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.background
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.Conversation
import ir.dorehami.app.chat.ConversationKind
import ir.dorehami.app.chat.Message
import ir.dorehami.app.chat.ModerationReport
import ir.dorehami.app.chat.MessageStatus
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private fun formatTime(ms:Long):String =
    if(ms<=0L) "" else SimpleDateFormat("HH:mm",Locale.getDefault()).format(Date(ms))

private fun statusMark(s:MessageStatus):String = when(s) {
    MessageStatus.SENDING -> "…"
    MessageStatus.SENT -> "✓"
    MessageStatus.DELIVERED,MessageStatus.READ -> "✓✓"
    MessageStatus.FAILED -> "!"
}

@Composable
fun ChatListScreen(
    repo:ChatRepository,
    refreshKey:Int,
    kind:ConversationKind,
    onOpen:(Conversation)->Unit,
) {
    var loaded by remember { mutableStateOf<List<Conversation>?>(null) }
    var failed by remember { mutableStateOf<String?>(null) }
    var retry by remember { mutableStateOf(0) }
    var query by remember { mutableStateOf("") }
    LaunchedEffect(repo,refreshKey,retry) {
        failed=null
        loaded=null
        try { loaded=repo.conversations() } catch(error:Exception) {
            failed=error.message ?: "دریافت گفتگوها ناموفق بود."
        }
    }
    val list=loaded?.filter { it.kind==kind }
    val normalizedQuery=query.trim()
    val filteredList=list?.filter {
        normalizedQuery.isBlank() ||
            it.title.contains(normalizedQuery,ignoreCase=true) ||
            it.lastMessage.contains(normalizedQuery,ignoreCase=true)
    }
    when {
        failed!=null -> Box(Modifier.fillMaxSize().padding(20.dp),contentAlignment=Alignment.Center) {
            Surface(
                modifier=Modifier.fillMaxWidth().widthIn(max=440.dp),
                shape=RoundedCornerShape(22.dp),
                color=MaterialTheme.colorScheme.surface,
                tonalElevation=2.dp,
                border=androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha=0.28f)),
            ) {
                Column(
                    Modifier.padding(horizontal=22.dp,vertical=24.dp),
                    horizontalAlignment=Alignment.CenterHorizontally,
                    verticalArrangement=Arrangement.spacedBy(10.dp),
                ) {
                    Surface(shape=CircleShape,color=MaterialTheme.colorScheme.errorContainer,modifier=Modifier.size(54.dp)) {
                        Box(contentAlignment=Alignment.Center) {
                            Text("!",style=MaterialTheme.typography.headlineMedium,color=MaterialTheme.colorScheme.error)
                        }
                    }
                    Text("بارگذاری گفتگوها انجام نشد",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    Text(failed!!,color=MaterialTheme.colorScheme.onSurfaceVariant,style=MaterialTheme.typography.bodySmall)
                    Button(onClick={retry++},shape=RoundedCornerShape(14.dp)) { Text("تلاش دوباره") }
                }
            }
        }
        list==null -> Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) {
            CircularProgressIndicator()
        }
        else -> Column(Modifier.fillMaxSize()) {
            OutlinedTextField(
                value=query,
                onValueChange={query=it},
                modifier=Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=8.dp),
                singleLine=true,
                shape=RoundedCornerShape(16.dp),
                placeholder={Text(if(kind==ConversationKind.GROUP) "جست‌وجو در گروه‌ها" else "جست‌وجوی گفتگوهای خصوصی")},
                leadingIcon={Text("⌕",style=MaterialTheme.typography.titleLarge)},
                trailingIcon={
                    if(query.isNotEmpty()) {
                        IconButton(onClick={query=""}) { Text("×") }
                    }
                },
            )
            when {
                filteredList.isNullOrEmpty() -> Box(Modifier.weight(1f).fillMaxWidth().padding(20.dp),contentAlignment=Alignment.Center) {
                    Surface(
                        modifier=Modifier.fillMaxWidth().widthIn(max=440.dp),
                        shape=RoundedCornerShape(24.dp),
                        color=MaterialTheme.colorScheme.surface,
                        tonalElevation=1.dp,
                        border=androidx.compose.foundation.BorderStroke(1.dp,MaterialTheme.colorScheme.outline),
                    ) {
                        Column(
                            Modifier.padding(horizontal=22.dp,vertical=26.dp),
                            horizontalAlignment=Alignment.CenterHorizontally,
                            verticalArrangement=Arrangement.spacedBy(9.dp),
                        ) {
                            Surface(
                                shape=CircleShape,
                                color=MaterialTheme.colorScheme.primaryContainer,
                                modifier=Modifier.size(68.dp),
                            ) {
                                Box(contentAlignment=Alignment.Center) {
                                    Text(
                                        if(list.isEmpty()) { if(kind==ConversationKind.GROUP) "👥" else "💬" } else "⌕",
                                        style=MaterialTheme.typography.headlineLarge,
                                    )
                                }
                            }
                            Text(
                                when {
                                    list.isEmpty() && kind==ConversationKind.GROUP -> "هنوز عضو گروهی نیستید"
                                    list.isEmpty() -> "هنوز گفتگوی خصوصی ندارید"
                                    else -> "نتیجه‌ای پیدا نشد"
                                },
                                style=MaterialTheme.typography.titleMedium,
                                fontWeight=FontWeight.Bold,
                            )
                            Text(
                                when {
                                    list.isEmpty() && kind==ConversationKind.GROUP -> "گروه‌هایی که به آن‌ها می‌پیوندید، اینجا نمایش داده می‌شوند."
                                    list.isEmpty() -> "گفتگوهای خصوصی شما پس از شروع اولین مکالمه اینجا دیده می‌شوند."
                                    else -> "عبارت جست‌وجو را کوتاه‌تر کنید یا آن را تغییر دهید."
                                },
                                color=MaterialTheme.colorScheme.onSurfaceVariant,
                                style=MaterialTheme.typography.bodySmall,
                            )
                            if(normalizedQuery.isNotBlank()) {
                                TextButton(onClick={query=""}) { Text("پاک‌کردن جست‌وجو") }
                            }
                        }
                    }
                }
                else -> LazyColumn(
                    Modifier.weight(1f).fillMaxWidth(),
                    contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=16.dp),
                    verticalArrangement=Arrangement.spacedBy(9.dp),
                ) {
                    items(filteredList,key={it.id}) { conversation ->
                        Surface(
                            onClick={onOpen(conversation)},
                            shape=RoundedCornerShape(18.dp),
                            color=MaterialTheme.colorScheme.surface,
                            tonalElevation=1.dp,
                            modifier=Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(18.dp)),
                        ) {
                            Row(
                                Modifier.padding(horizontal=15.dp,vertical=14.dp),
                                verticalAlignment=Alignment.CenterVertically,
                            ) {
                                DorehamiAvatar(conversation.title, 48.dp)
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(conversation.title,fontWeight=FontWeight.Bold,maxLines=1,overflow=TextOverflow.Ellipsis)
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        conversation.lastMessage,
                                        style=MaterialTheme.typography.bodyMedium,
                                        color=MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines=1,
                                        overflow=TextOverflow.Ellipsis,
                                    )
                                }
                                Spacer(Modifier.width(8.dp))
                                Text(formatTime(conversation.timeMillis),style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                                if(conversation.unread > 0) {
                                    Spacer(Modifier.width(7.dp))
                                    Surface(
                                        shape=CircleShape,
                                        color=MaterialTheme.colorScheme.primary,
                                        contentColor=MaterialTheme.colorScheme.onPrimary,
                                        modifier=Modifier.defaultMinSize(minWidth=22.dp,minHeight=22.dp),
                                    ) {
                                        Box(contentAlignment=Alignment.Center,modifier=Modifier.padding(horizontal=5.dp,vertical=2.dp)) {
                                            Text(
                                                if(conversation.unread > 99) "99+" else conversation.unread.toString(),
                                                style=MaterialTheme.typography.labelSmall,
                                                fontWeight=FontWeight.Bold,
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun ChatScreen(repo:ChatRepository,conversation:Conversation,onBack:()->Unit) {
    BackHandler(onBack=onBack)
    var messages by remember { mutableStateOf<List<Message>>(emptyList()) }
    var chatLoadError by remember { mutableStateOf<String?>(null) }
    var loadRetry by remember { mutableStateOf(0) }
    var sendingBusy by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf("") }
    val scope=rememberCoroutineScope()
    val listState=rememberLazyListState()
    var reportTarget by remember { mutableStateOf<Message?>(null) }
    var reportDetails by remember { mutableStateOf("") }
    var appealReports by remember { mutableStateOf<List<ModerationReport>?>(null) }
    var selectedAppeal by remember { mutableStateOf<ModerationReport?>(null) }
    var appealReason by remember { mutableStateOf("") }
    var actionBusy by remember { mutableStateOf(false) }
    var actionFeedback by remember { mutableStateOf<String?>(null) }
    var showGroupManagement by remember { mutableStateOf(false) }
    var nextMessageCursor by remember { mutableStateOf<String?>(null) }
    var hasOlderMessages by remember { mutableStateOf(false) }
    var loadingOlderMessages by remember { mutableStateOf(false) }

    LaunchedEffect(repo,conversation.id,loadRetry) {
        chatLoadError=null
        nextMessageCursor=null
        hasOlderMessages=false
        try {
            val page=repo.messagePage(conversation.id, null, 50)
            messages=page.messages
            nextMessageCursor=page.nextCursor
            hasOlderMessages=page.hasMore
            page.messages.lastOrNull()?.let { latest ->
                try { repo.markRead(conversation.id, latest.id) } catch (_: Exception) { }
            }
        } catch(error:Exception) {
            chatLoadError=error.message ?: "دریافت پیام‌ها ناموفق بود."
        }
    }
    LaunchedEffect(messages.lastOrNull()?.id) { if(messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex + if(hasOlderMessages) 1 else 0) }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding()) {
        Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=2.dp) {
            Column(
                Modifier.fillMaxWidth().padding(horizontal=14.dp,vertical=10.dp),
                verticalArrangement=Arrangement.spacedBy(6.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment=Alignment.CenterVertically,
                ) {
                    TextButton(onClick=onBack, contentPadding=PaddingValues(horizontal=8.dp, vertical=6.dp)) {
                        Text("بازگشت", style=MaterialTheme.typography.labelLarge)
                    }
                    DorehamiAvatar(conversation.title, 44.dp)
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(conversation.title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold,maxLines=1)
                        Text(
                            if(conversation.kind==ConversationKind.GROUP) "گروه" else "چت خصوصی",
                            style=MaterialTheme.typography.labelSmall,
                            color=MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement=Arrangement.End,
                    verticalAlignment=Alignment.CenterVertically,
                ) {
                    if (conversation.kind == ConversationKind.GROUP) {
                        TextButton(enabled=!actionBusy,onClick={showGroupManagement=true}) {
                            Text("مدیریت اعضا", style=MaterialTheme.typography.labelMedium)
                        }
                    }
                    TextButton(
                        enabled=!actionBusy,
                        onClick={
                            scope.launch {
                                actionBusy=true
                                actionFeedback=null
                                try { appealReports=repo.reportsAgainstMe() }
                                catch(error:Exception) { actionFeedback=error.message ?: "دریافت وضعیت اعتراض‌ها ناموفق بود." }
                                finally { actionBusy=false }
                            }
                        },
                    ) { Text("اعتراض‌ها", style=MaterialTheme.typography.labelMedium) }
                }
            }
        }
        if(actionFeedback!=null) {
            Text(actionFeedback!!,modifier=Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=4.dp),color=MaterialTheme.colorScheme.secondary)
        }
        if(chatLoadError!=null) {
            Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=6.dp),verticalAlignment=Alignment.CenterVertically) {
                Text(chatLoadError!!,modifier=Modifier.weight(1f),color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
                TextButton(onClick={loadRetry++}) { Text("تلاش دوباره") }
            }
        }
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(),
            state=listState,
            contentPadding=PaddingValues(horizontal=14.dp,vertical=16.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp),
        ) {
            if(hasOlderMessages) {
                item(key="load_older_messages") {
                    TextButton(
                        enabled=!loadingOlderMessages && nextMessageCursor!=null,
                        onClick={
                            val cursor=nextMessageCursor
                            if(cursor!=null) scope.launch {
                                loadingOlderMessages=true
                                try {
                                    val older=repo.messagePage(conversation.id,cursor,50)
                                    messages=older.messages+messages
                                    nextMessageCursor=older.nextCursor
                                    hasOlderMessages=older.hasMore
                                } catch(error:Exception) {
                                    chatLoadError=error.message ?: "بارگذاری پیام‌های قدیمی‌تر ناموفق بود."
                                } finally { loadingOlderMessages=false }
                            }
                        },
                        modifier=Modifier.fillMaxWidth(),
                    ) { Text(if(loadingOlderMessages) "در حال دریافت…" else "نمایش پیام‌های قدیمی‌تر") }
                }
            }
            if(messages.isEmpty()) {
                item {
                    Box(Modifier.fillParentMaxSize(),contentAlignment=Alignment.Center) {
                        Column(horizontalAlignment=Alignment.CenterHorizontally) {
                            Text("💬",style=MaterialTheme.typography.displaySmall)
                            Spacer(Modifier.height(8.dp))
                            Text("هنوز پیامی در این گفتگو نیست",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
                            Text("اولین پیام را شما بفرستید",style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            } else items(messages,key={it.id}) {
                MessageBubble(it, onReport={ if(!it.mine) { reportTarget=it; reportDetails="" } })
            }
        }
        Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=3.dp) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=10.dp),
                verticalAlignment=Alignment.CenterVertically,
            ) {
                OutlinedTextField(
                    text,{text=it},
                    modifier=Modifier.weight(1f),
                    placeholder={Text("پیام خود را بنویسید…")},
                    maxLines=4,
                    shape=RoundedCornerShape(20.dp),
                )
                Spacer(Modifier.width(8.dp))
                Button(
                    enabled=!sendingBusy && text.isNotBlank(),
                    onClick={
                        val value=text.trim()
                        scope.launch {
                            sendingBusy=true
                            actionFeedback=null
                            try {
                                val sent=repo.send(conversation.id,value)
                                messages=messages+sent
                                if(text.trim()==value) text=""
                            } catch(error:Exception) {
                                actionFeedback=error.message ?: "ارسال پیام ناموفق بود؛ متن پیام حفظ شد."
                            } finally { sendingBusy=false }
                        }
                    },
                    shape=RoundedCornerShape(16.dp),
                    contentPadding=PaddingValues(horizontal=16.dp,vertical=14.dp),
                ) { Text(if(sendingBusy) "در حال ارسال…" else "ارسال") }
            }
        }
    }

    if(appealReports!=null) {
        AlertDialog(
            onDismissRequest={appealReports=null},
            title={Text("گزارش‌های تأییدشده علیه حساب شما")},
            text={
                Column {
                    val reports=appealReports.orEmpty()
                    if(reports.isEmpty()) Text("گزارش تأییدشده‌ای برای اعتراض وجود ندارد.")
                    reports.forEach { report ->
                        Column(Modifier.fillMaxWidth().padding(vertical=6.dp)) {
                            Text(report.messageText,style=MaterialTheme.typography.bodyMedium,fontWeight=FontWeight.SemiBold)
                            Text("دلیل تصمیم: "+report.decisionReason,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                            when(report.appealStatus) {
                                null -> TextButton(
                                    enabled=!actionBusy,
                                    onClick={ selectedAppeal=report; appealReason=""; appealReports=null },
                                ) { Text("ثبت اعتراض") }
                                "pending" -> Text("اعتراض در انتظار بررسی است.",color=MaterialTheme.colorScheme.secondary)
                                "upheld" -> Text("اعتراض پذیرفته نشد: "+(report.appealDecisionReason ?: "تصمیم نهایی ثبت شده است."))
                                "overturned" -> Text("تصمیم قبلی لغو شده است: "+(report.appealDecisionReason ?: ""))
                                else -> Text("وضعیت اعتراض: "+report.appealStatus)
                            }
                            HorizontalDivider()
                        }
                    }
                }
            },
            confirmButton={ TextButton(onClick={appealReports=null}) { Text("بستن") } },
        )
    }

    if(selectedAppeal!=null) {
        AlertDialog(
            onDismissRequest={ if(!actionBusy) selectedAppeal=null },
            title={Text("ثبت درخواست بازبینی مستقل")},
            text={
                Column {
                    Text(selectedAppeal!!.messageText,style=MaterialTheme.typography.bodySmall)
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value=appealReason,
                        onValueChange={appealReason=it.take(1000)},
                        label={Text("دلیل اعتراض")},
                        placeholder={Text("حداقل ۱۰ نویسه توضیح دهید")},
                        minLines=3,
                        maxLines=5,
                    )
                }
            },
            confirmButton={
                TextButton(
                    enabled=!actionBusy && appealReason.trim().length in 10..1000,
                    onClick={
                        val reportId=selectedAppeal!!.reportId
                        val reason=appealReason.trim()
                        scope.launch {
                            actionBusy=true
                            try {
                                repo.submitAppeal(reportId,reason)
                                actionFeedback="اعتراض ثبت شد و برای بررسی مستقل ارسال شد."
                                appealReports=repo.reportsAgainstMe()
                            } catch(error:Exception) {
                                actionFeedback=error.message ?: "ثبت اعتراض ناموفق بود."
                            } finally {
                                actionBusy=false
                                selectedAppeal=null
                            }
                        }
                    },
                ) { Text(if(actionBusy) "در حال ثبت…" else "ارسال اعتراض") }
            },
            dismissButton={TextButton(enabled=!actionBusy,onClick={selectedAppeal=null}) { Text("انصراف") }},
        )
    }

    if(reportTarget!=null) {
        AlertDialog(
            onDismissRequest={ if(!actionBusy) reportTarget=null },
            title={Text("گزارش پیام")},
            text={
                Column {
                    Text(reportTarget!!.text,style=MaterialTheme.typography.bodySmall)
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value=reportDetails,
                        onValueChange={reportDetails=it.take(1000)},
                        label={Text("دلیل گزارش")},
                        placeholder={Text("توضیح دهید چه موردی را گزارش می‌کنید")},
                        minLines=2,
                        maxLines=4,
                    )
                }
            },
            confirmButton={
                TextButton(
                    enabled=!actionBusy && reportDetails.trim().isNotEmpty(),
                    onClick={
                        val target=reportTarget!!
                        val details=reportDetails.trim()
                        scope.launch {
                            actionBusy=true
                            try {
                                repo.reportMessage(conversation.id,target.id,"other",details)
                                actionFeedback="گزارش شما برای بررسی ثبت شد."
                            } catch(error:Exception) {
                                actionFeedback=error.message ?: "ثبت گزارش ناموفق بود."
                            } finally {
                                actionBusy=false
                                reportTarget=null
                            }
                        }
                    },
                ) { Text(if(actionBusy) "در حال ثبت…" else "ثبت گزارش") }
            },
            dismissButton={TextButton(enabled=!actionBusy,onClick={reportTarget=null}) { Text("انصراف") }},
        )
    }

    if (showGroupManagement && conversation.kind == ConversationKind.GROUP) {
        GroupManagementDialog(
            repo = repo,
            conversation = conversation,
            onDismiss = { showGroupManagement = false },
            onLeft = { showGroupManagement = false; onBack() },
        )
    }
}

@Composable
private fun MessageBubble(message:Message,onReport:()->Unit) {
    val scheme=MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth(),horizontalArrangement=if(message.mine) Arrangement.Start else Arrangement.End) {
        Surface(
            shape=RoundedCornerShape(
                topStart=18.dp,
                topEnd=18.dp,
                bottomEnd=if(message.mine) 5.dp else 18.dp,
                bottomStart=if(message.mine) 18.dp else 5.dp,
            ),
            color=if(message.mine) scheme.primary else scheme.surface,
            contentColor=if(message.mine) scheme.onPrimary else scheme.onSurface,
            modifier=Modifier
                .widthIn(max=360.dp)
                .then(if(message.mine) Modifier else Modifier.border(1.dp, scheme.outline, RoundedCornerShape(18.dp))),
        ) {
            Column(Modifier.padding(horizontal=12.dp,vertical=8.dp)) {
                Row(verticalAlignment=Alignment.CenterVertically) {
                    Text(
                        message.senderUsername.ifBlank { if (message.mine) "شما" else "کاربر" },
                        style=MaterialTheme.typography.labelSmall,
                        fontWeight=FontWeight.SemiBold,
                    )
                    if (message.senderIsVerified) {
                        Spacer(Modifier.width(5.dp))
                        Surface(
                            shape=CircleShape,
                            color=Color(0xFF1688E8),
                            modifier=Modifier.size(15.dp),
                        ) {
                            Box(contentAlignment=Alignment.Center) {
                                Text("✓", color=Color.White, style=MaterialTheme.typography.labelSmall, fontWeight=FontWeight.Bold)
                            }
                        }
                    }
                }
                Spacer(Modifier.height(3.dp))
                Text(message.text)
                if(!message.mine) {
                    TextButton(onClick=onReport,contentPadding=PaddingValues(horizontal=4.dp,vertical=0.dp)) {
                        Text("گزارش پیام",style=MaterialTheme.typography.labelSmall)
                    }
                }
                Row(
                    modifier=Modifier.align(Alignment.End),
                    verticalAlignment=Alignment.CenterVertically,
                ) {
                    Text(
                        formatTime(message.timeMillis),
                        style=MaterialTheme.typography.labelSmall,
                    )
                    if(message.mine) {
                        Text(
                            " "+statusMark(message.status),
                            style=MaterialTheme.typography.labelSmall,
                            color=if(message.status==MessageStatus.READ) Color(0xFF64B5F6) else LocalContentColor.current,
                        )
                    }
                }
            }
        }
    }
}
