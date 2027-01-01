package ir.dorehami.app.stories

import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import ir.dorehami.app.Config
import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.ApiResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URL
import javax.net.ssl.HttpsURLConnection

private const val MAX_STORY_BYTES = 10 * 1024 * 1024

private fun decodeStoryBitmap(url: String): androidx.compose.ui.graphics.ImageBitmap? {
    require(url.startsWith("https://")) { "استوری باید از نشانی امن دریافت شود." }

    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    val boundsConnection = URL(url).openConnection() as? HttpsURLConnection
        ?: throw IllegalArgumentException("نشانی تصویر امن نیست.")
    boundsConnection.connectTimeout = 10_000
    boundsConnection.readTimeout = 15_000
    boundsConnection.instanceFollowRedirects = false
    try {
        if (boundsConnection.responseCode !in 200..299) return null
        boundsConnection.inputStream.use { BitmapFactory.decodeStream(it, null, bounds) }
    } finally {
        boundsConnection.disconnect()
    }

    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sampleSize = 1
    while (bounds.outWidth / sampleSize > 1600 || bounds.outHeight / sampleSize > 1600) {
        sampleSize *= 2
    }
    val options = BitmapFactory.Options().apply { inSampleSize = sampleSize }
    val imageConnection = URL(url).openConnection() as? HttpsURLConnection
        ?: throw IllegalArgumentException("نشانی تصویر امن نیست.")
    imageConnection.connectTimeout = 10_000
    imageConnection.readTimeout = 15_000
    imageConnection.instanceFollowRedirects = false
    try {
        if (imageConnection.responseCode !in 200..299) return null
        return imageConnection.inputStream.use {
            BitmapFactory.decodeStream(it, null, options)?.asImageBitmap()
        }
    } finally {
        imageConnection.disconnect()
    }
}

@Composable
fun StoriesScreen(store: SessionStore) {
    val context = LocalContext.current
    val repository = remember(store) { StoriesRepository(store) }
    val scope = rememberCoroutineScope()
    var groups by remember { mutableStateOf<List<StoryOwnerGroup>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    var uploading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    var nextCursor by remember { mutableStateOf<String?>(null) }
    var loadingMore by remember { mutableStateOf(false) }
    var mediaUrl by remember { mutableStateOf<String?>(null) }
    var selectedStories by remember { mutableStateOf<List<StoryItem>>(emptyList()) }
    var currentStoryIndex by remember { mutableIntStateOf(0) }
    var mediaBitmap by remember { mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null) }
    var mediaLoading by remember { mutableStateOf(false) }

    LaunchedEffect(Config.USE_STORIES_API, refresh) {
        if (Config.USE_STORIES_API) {
            loading = true
            error = null
            val result = repository.feed()
            groups = result.groups
            nextCursor = result.nextCursor
            error = result.error?.message
            loading = false
        }
    }

    LaunchedEffect(mediaUrl) {
        val url = mediaUrl ?: return@LaunchedEffect
        mediaLoading = true
        mediaBitmap = null
        mediaBitmap = withContext(Dispatchers.IO) {
            runCatching { decodeStoryBitmap(url) }.getOrNull()
        }
        mediaLoading = false
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null && Config.USE_STORIES_API) {
            scope.launch {
                uploading = true
                error = null
                val result = runCatching {
                    val mediaType = context.contentResolver.getType(uri)
                        ?: throw IllegalArgumentException("نوع تصویر قابل تشخیص نیست.")
                    if (mediaType !in setOf("image/jpeg", "image/png", "image/webp")) {
                        throw IllegalArgumentException("فقط تصویر JPEG، PNG یا WebP پذیرفته می‌شود.")
                    }
                    val bytes = withContext(Dispatchers.IO) {
                        context.contentResolver.openInputStream(uri)?.use { input ->
                            val output = java.io.ByteArrayOutputStream()
                            val buffer = ByteArray(8192)
                            var total = 0
                            while (true) {
                                val count = input.read(buffer)
                                if (count < 0) break
                                total += count
                                require(total <= MAX_STORY_BYTES) { "حجم تصویر نباید بیشتر از ۱۰ مگابایت باشد." }
                                output.write(buffer, 0, count)
                            }
                            output.toByteArray()
                        } ?: throw IllegalArgumentException("خواندن تصویر ناموفق بود.")
                    }
                    require(bytes.isNotEmpty()) { "فایل تصویر خالی است." }
                    repository.uploadImage(bytes, mediaType)
                }
                result.onSuccess { uploadResult ->
                    when (uploadResult) {
                        is ApiResult.Ok -> refresh++
                        is ApiResult.Fail -> error = uploadResult.message
                    }
                }.onFailure { error = it.message ?: "بارگذاری استوری ناموفق بود." }
                uploading = false
            }
        }
    }

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("استوری‌ها", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
                Text("فقط دوستان پذیرفته‌شده؛ انقضا پس از ۲۴ ساعت", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (Config.USE_STORIES_API) {
                Button(onClick = { picker.launch("image/*") }, enabled = !uploading) {
                    Text(if (uploading) "در حال ارسال…" else "افزودن تصویر")
                }
            }
        }
        Spacer(Modifier.height(16.dp))
        if (!Config.USE_STORIES_API) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("سرویس استوری تا تکمیل storage خصوصی، اسکن امنیتی و تست محیط آزمایشی غیرفعال است.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
            error?.let {
                Text(it, color = MaterialTheme.colorScheme.error)
                TextButton(onClick = { refresh++ }) { Text("تلاش دوباره") }
            }
            if (!loading && groups.isEmpty() && error == null) {
                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Text("هنوز استوری فعالی از دوستانتان وجود ندارد.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            } else {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(groups, key = { it.ownerId }) { group ->
                        Card(
                            onClick = {
                                selectedStories = group.stories
                                currentStoryIndex = 0
                                group.stories.firstOrNull()?.let { story ->
                                    scope.launch {
                                        when (val result = repository.mediaUrl(story.id)) {
                                            is ApiResult.Ok -> mediaUrl = result.json.optString("mediaUrl").takeIf(String::isNotBlank)
                                            is ApiResult.Fail -> error = result.message
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.size(48.dp)) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Text(group.ownerDisplayName.take(1).ifBlank { "د" }, fontWeight = FontWeight.Bold)
                                    }
                                }
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(group.ownerDisplayName, fontWeight = FontWeight.Bold)
                                    Text("${group.stories.size} تصویر", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Text(if (group.stories.any { !it.viewedByMe }) "●" else "○", color = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                    if (nextCursor != null) {
                        item {
                            TextButton(
                                onClick = {
                                    val cursor = nextCursor ?: return@TextButton
                                    scope.launch {
                                        loadingMore = true
                                        val page = repository.feed(cursor)
                                        if (page.error != null) error = page.error.message
                                        else {
                                            groups = groups + page.groups
                                            nextCursor = page.nextCursor
                                        }
                                        loadingMore = false
                                    }
                                },
                                enabled = !loadingMore,
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(if (loadingMore) "در حال دریافت…" else "نمایش استوری‌های بیشتر") }
                        }
                    }
                }
            }
        }
    }

    if (mediaUrl != null) {
        Dialog(onDismissRequest = { mediaUrl = null; mediaBitmap = null; selectedStories = emptyList() }) {
            Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                        selectedStories.forEachIndexed { index, _ ->
                            LinearProgressIndicator(
                                progress = { if (index < currentStoryIndex) 1f else if (index == currentStoryIndex && !mediaLoading) 1f else 0f },
                                modifier = Modifier.weight(1f).padding(horizontal = 2.dp),
                            )
                        }
                    }
                    Box(Modifier.fillMaxWidth().heightIn(min = 260.dp, max = 520.dp), contentAlignment = Alignment.Center) {
                        when {
                            mediaLoading -> CircularProgressIndicator()
                            mediaBitmap != null -> Image(mediaBitmap!!, contentDescription = "استوری", modifier = Modifier.fillMaxWidth(), contentScale = ContentScale.Fit)
                            else -> Text("نمایش تصویر ناموفق بود.")
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        TextButton(
                            enabled = currentStoryIndex > 0 && !mediaLoading,
                            onClick = {
                                val index = currentStoryIndex - 1
                                currentStoryIndex = index
                                scope.launch {
                                    when (val result = repository.mediaUrl(selectedStories[index].id)) {
                                        is ApiResult.Ok -> mediaUrl = result.json.optString("mediaUrl").takeIf(String::isNotBlank)
                                        is ApiResult.Fail -> error = result.message
                                    }
                                }
                            },
                        ) { Text("قبلی") }
                        Text("${currentStoryIndex + 1} / ${selectedStories.size}", style = MaterialTheme.typography.labelMedium)
                        TextButton(
                            enabled = currentStoryIndex < selectedStories.lastIndex && !mediaLoading,
                            onClick = {
                                val index = currentStoryIndex + 1
                                currentStoryIndex = index
                                scope.launch {
                                    when (val result = repository.mediaUrl(selectedStories[index].id)) {
                                        is ApiResult.Ok -> mediaUrl = result.json.optString("mediaUrl").takeIf(String::isNotBlank)
                                        is ApiResult.Fail -> error = result.message
                                    }
                                }
                            },
                        ) { Text("بعدی") }
                    }
                }
            }
        }
    }
}
