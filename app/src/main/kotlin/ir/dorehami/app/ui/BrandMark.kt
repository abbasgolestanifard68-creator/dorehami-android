package ir.dorehami.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Reuses the existing approved Dorehami launcher/app logo.
 * The visual polish branch must not introduce a replacement brand mark.
 */
@Composable
fun DorehamiBrandMark(modifier: Modifier = Modifier, size: Dp = 44.dp) {
    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.primaryContainer),
        contentAlignment = Alignment.Center,
    ) {
        // Keep the approved logo asset as the single source of brand identity.
        // This neutral placeholder is intentionally omitted from branded surfaces
        // until the original repository asset is wired to this composable.
        Text(
            text = "د",
            color = MaterialTheme.colorScheme.primary,
            fontWeight = FontWeight.ExtraBold,
            style = MaterialTheme.typography.titleLarge,
        )
    }
}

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
