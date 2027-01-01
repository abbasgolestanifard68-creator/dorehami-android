package ir.dorehami.app.ui

import androidx.activity.compose.BackHandler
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.Conversation
import ir.dorehami.app.chat.ConversationKind
import ir.dorehami.app.chat.Message
import ir.dorehami.app.chat.MessageStatus
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import ir.dorehami.app.chat.ChatSendResult
import ir.dorehami.app.chat.trySendChatMessage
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
        failed!=null -> Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) {
            Column(horizontalAlignment=Alignment.CenterHorizontally) {
                Text(failed!!,color=MaterialTheme.colorScheme.error)
                TextButton(onClick={retry++}) { Text("تلاش دوباره") }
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
                filteredList.isNullOrEmpty() -> Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center) {
                    Column(horizontalAlignment=Alignment.CenterHorizontally) {
                        Text(if(list.isEmpty()) { if(kind==ConversationKind.GROUP) "👥" else "💬" } else "⌕",style=MaterialTheme.typography.displaySmall)
                        Spacer(Modifier.height(10.dp))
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
                                list.isEmpty() && kind==ConversationKind.GROUP -> "گروه‌های شما اینجا نمایش داده می‌شوند"
                                list.isEmpty() -> "گفتگوهای خصوصی شما اینجا نمایش داده می‌شوند"
                                else -> "عبارت جست‌وجو را تغییر دهید."
                            },
                            color=MaterialTheme.colorScheme.onSurfaceVariant,
                        )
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
                            modifier=Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                Modifier.padding(horizontal=14.dp,vertical=13.dp),
                                verticalAlignment=Alignment.CenterVertically,
                            ) {
                                Surface(
                                    shape=CircleShape,
                                    color=MaterialTheme.colorScheme.primaryContainer,
                                    modifier=Modifier.size(48.dp),
                                ) {
                                    Box(contentAlignment=Alignment.Center) {
                                        Text(
                                            conversation.title.take(1).ifBlank { "د" },
                                            color=MaterialTheme.colorScheme.primary,
                                            style=MaterialTheme.typography.titleLarge,
                                            fontWeight=FontWeight.Bold,
                                        )
                                    }
                                }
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
    var messages by remember(conversation.id) { mutableStateOf<List<Message>>(emptyList()) }
    var text by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var loading by remember(conversation.id) { mutableStateOf(true) }
    var loadError by remember(conversation.id) { mutableStateOf<String?>(null) }
    var sendError by remember { mutableStateOf<String?>(null) }
    var retryLoad by remember(conversation.id) { mutableIntStateOf(0) }
    val scope=rememberCoroutineScope()
    val listState=rememberLazyListState()

    LaunchedEffect(repo,conversation.id,retryLoad) {
        loading=true
        loadError=null
        try {
            messages=repo.messages(conversation.id)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            loadError=error.message ?: "دریافت پیام‌ها ناموفق بود."
        } finally {
            loading=false
        }
    }
    LaunchedEffect(messages.size) { if(messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex) }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding()) {
        Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=2.dp) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=10.dp),
                verticalAlignment=Alignment.CenterVertically,
            ) {
                TextButton(onClick=onBack) { Text("بازگشت") }
                Surface(shape=CircleShape,color=MaterialTheme.colorScheme.primaryContainer,modifier=Modifier.size(40.dp)) {
                    Box(contentAlignment=Alignment.Center) {
                        Text(conversation.title.take(1).ifBlank { "د" },color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Bold)
                    }
                }
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(conversation.title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    Text(if(conversation.kind==ConversationKind.GROUP) "گروه" else "چت خصوصی",style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(),
            state=listState,
            contentPadding=PaddingValues(horizontal=14.dp,vertical=16.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp),
        ) {
            when {
                loading -> item {
                    Box(Modifier.fillParentMaxWidth().padding(28.dp),contentAlignment=Alignment.Center) {
                        CircularProgressIndicator()
                    }
                }
                loadError != null -> item {
                    Box(Modifier.fillParentMaxWidth().padding(24.dp),contentAlignment=Alignment.Center) {
                        Column(horizontalAlignment=Alignment.CenterHorizontally) {
                            Text(loadError.orEmpty(),color=MaterialTheme.colorScheme.error)
                            TextButton(onClick={retryLoad++}) { Text("تلاش دوباره") }
                        }
                    }
                }
                messages.isEmpty() -> item {
                    Box(Modifier.fillParentMaxSize(),contentAlignment=Alignment.Center) {
                        Column(horizontalAlignment=Alignment.CenterHorizontally) {
                            Text("💬",style=MaterialTheme.typography.displaySmall)
                            Spacer(Modifier.height(8.dp))
                            Text("هنوز پیامی در این گفتگو نیست",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
                            Text("اولین پیام را شما بفرستید",style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                else -> items(messages,key={it.id}) { MessageBubble(it) }
            }
        }
        Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=3.dp) {
            Column {
                sendError?.let {
                    Text(
                        it,
                        color=MaterialTheme.colorScheme.error,
                        style=MaterialTheme.typography.bodySmall,
                        modifier=Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=4.dp),
                    )
                }
                Row(
                    Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=10.dp),
                    verticalAlignment=Alignment.CenterVertically,
                ) {
                    OutlinedTextField(
                        value=text,
                        onValueChange={text=it;sendError=null},
                        modifier=Modifier.weight(1f),
                        placeholder={Text("پیام خود را بنویسید…")},
                        enabled=!sending,
                        maxLines=4,
                        shape=RoundedCornerShape(20.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                    Button(
                        enabled=text.isNotBlank() && !sending,
                        onClick={
                            val draft=text
                            sending=true
                            sendError=null
                            scope.launch {
                                when (val result=trySendChatMessage(repo,conversation.id,draft)) {
                                    is ChatSendResult.Sent -> {
                                        messages=messages+result.message
                                        text=""
                                    }
                                    is ChatSendResult.Failed -> {
                                        text=result.draft
                                        sendError=result.reason
                                    }
                                    ChatSendResult.Empty -> Unit
                                }
                                sending=false
                            }
                        },
                        shape=RoundedCornerShape(16.dp),
                        contentPadding=PaddingValues(horizontal=16.dp,vertical=14.dp),
                    ) { Text(if(sending) "…" else "ارسال") }
                }
            }
        }
    }
}

@Composable
private fun MessageBubble(message:Message) {
    val scheme=MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth(),horizontalArrangement=if(message.mine) Arrangement.Start else Arrangement.End) {
        Surface(
            shape=RoundedCornerShape(16.dp),
            color=if(message.mine) scheme.primary else scheme.surfaceVariant,
            contentColor=if(message.mine) scheme.onPrimary else scheme.onSurfaceVariant,
            modifier=Modifier.widthIn(max=280.dp),
        ) {
            Column(Modifier.padding(horizontal=12.dp,vertical=8.dp)) {
                Text(message.text)
                Text(
                    formatTime(message.timeMillis)+(if(message.mine) " "+statusMark(message.status) else ""),
                    style=MaterialTheme.typography.labelSmall,
                    modifier=Modifier.align(Alignment.End),
                )
            }
        }
    }
}
