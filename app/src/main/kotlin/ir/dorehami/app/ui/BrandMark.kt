package ir.dorehami.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.foundation.Image
import androidx.compose.material3.Text
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import ir.dorehami.app.R

/** Uses the existing approved launcher artwork; visual refresh must not redesign the app logo. */
@Composable
fun DorehamiBrandMark(modifier: Modifier = Modifier, size: Dp = 44.dp) {
    Image(
        painter = painterResource(R.mipmap.ic_launcher_round),
        contentDescription = "لوگوی اصلی دورهمی",
        contentScale = ContentScale.Fit,
        modifier = modifier.size(size).clip(CircleShape),
    )
}

/** Initial-based avatar for accounts without a profile photo; not a brand mark. */
@Composable
fun DorehamiAvatar(name: String, size: Dp = 48.dp) {
    val initial = name.trim().firstOrNull()?.toString()?.uppercase() ?: "د"
    Surface(
        modifier = Modifier.size(size),
        shape = CircleShape,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(initial, fontWeight = FontWeight.Bold)
        }
    }
}
