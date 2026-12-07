package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.Conversation
import ir.dorehami.app.chat.GroupMember
import kotlinx.coroutines.launch

@Composable
fun GroupManagementDialog(
    repo: ChatRepository,
    conversation: Conversation,
    onDismiss: () -> Unit,
    onLeft: () -> Unit,
) {
    var members by remember { mutableStateOf<List<GroupMember>?>(null) }
    var username by remember { mutableStateOf("") }
    var transferUsername by remember { mutableStateOf("") }
    var title by remember { mutableStateOf(conversation.title) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(repo, conversation.id, refresh) {
        try {
            error = null
            members = repo.groupMembers(conversation.id)
        } catch (e: Exception) {
            error = e.message ?: "دریافت اعضای گروه ناموفق بود."
        }
    }

    fun runAction(action: suspend () -> Unit, after: (() -> Unit)? = null) {
        scope.launch {
            busy = true
            error = null
            try {
                action()
                refresh++
                after?.invoke()
            } catch (e: Exception) {
                error = e.message ?: "انجام عملیات ناموفق بود."
            } finally {
                busy = false
            }
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("مدیریت گروه") },
        text = {
            Column(
                Modifier.fillMaxWidth().heightIn(max = 500.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(conversation.title, style = MaterialTheme.typography.titleMedium)
                if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                if (members == null && error == null) {
                    Box(Modifier.fillMaxWidth().padding(12.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                } else {
                    Text("اعضای فعال (${members?.size ?: 0}/100)", style = MaterialTheme.typography.labelLarge)
                    members.orEmpty().forEach { member ->
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(member.username, style = MaterialTheme.typography.bodyMedium)
                                Text(
                                    when (member.role) {
                                        "owner" -> "مالک گروه"
                                        "admin" -> "مدیر گروه"
                                        else -> "عضو"
                                    },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            TextButton(
                                enabled = !busy && member.role != "owner",
                                onClick = {
                                    runAction({ repo.removeGroupMember(conversation.id, member.username) })
                                },
                            ) { Text("حذف") }
                        }
                        HorizontalDivider()
                    }
                }

                Text("افزودن عضو", style = MaterialTheme.typography.labelLarge)
                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it.take(30) },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    label = { Text("نام کاربری") },
                    placeholder = { Text("username") },
                )
                OutlinedButton(
                    enabled = !busy && username.matches(Regex("^[A-Za-z0-9_]{3,30}$")),
                    onClick = {
                        val value = username.trim()
                        runAction({ repo.addGroupMember(conversation.id, value) }) { username = "" }
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("افزودن به گروه") }

                HorizontalDivider()
                Text("تغییر نام گروه", style = MaterialTheme.typography.labelLarge)
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it.take(80) },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                )
                OutlinedButton(
                    enabled = !busy && title.trim().isNotEmpty() && title.trim() != conversation.title,
                    onClick = { runAction({ repo.renameGroup(conversation.id, title.trim()) }) },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("ذخیره نام گروه") }

                HorizontalDivider()
                Text("انتقال مالکیت", style = MaterialTheme.typography.labelLarge)
                OutlinedTextField(
                    value = transferUsername,
                    onValueChange = { transferUsername = it.take(30) },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    label = { Text("نام کاربری عضو جدید") },
                )
                OutlinedButton(
                    enabled = !busy && transferUsername.matches(Regex("^[A-Za-z0-9_]{3,30}$")),
                    onClick = {
                        val value = transferUsername.trim()
                        runAction({ repo.transferGroupOwnership(conversation.id, value) }) { transferUsername = "" }
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("انتقال مالکیت گروه") }

                HorizontalDivider()
                Text(
                    "مالک گروه برای خروج ابتدا باید مالکیت را به یکی از اعضای فعال منتقل کند.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                TextButton(
                    enabled = !busy,
                    onClick = { runAction({ repo.leaveGroup(conversation.id) }, onLeft) },
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                ) { Text("خروج از گروه") }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = onDismiss) { Text("بستن") }
        },
    )
}
