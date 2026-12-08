package ir.dorehami.app.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** نشان برداری سبک دورهمی؛ بدون تصویر خارجی و مقیاس‌پذیر در تمام اندازه‌ها */
@Composable
fun DorehamiBrandMark(modifier: Modifier = Modifier, size: Dp = 44.dp) {
    Canvas(
        modifier = modifier
            .size(size)
            .semantics { contentDescription = "نشان دورهمی" },
    ) {
        val s = this.size.minDimension
        val center = Offset(this.size.width / 2f, this.size.height / 2f)
        drawCircle(color = DeepNavy, radius = s * .49f, center = center)
        drawCircle(color = Gold, radius = s * .455f, center = center, style = Stroke(width = s * .025f))
        drawCircle(color = Emerald, radius = s * .34f, center = Offset(center.x, center.y + s * .02f))
        val headRadius = s * .075f
        drawCircle(White, headRadius, Offset(center.x, center.y - s * .17f))
        drawCircle(White, headRadius * .82f, Offset(center.x - s * .18f, center.y - s * .09f))
        drawCircle(White, headRadius * .82f, Offset(center.x + s * .18f, center.y - s * .09f))
        drawRoundRect(
            color = White,
            topLeft = Offset(center.x - s * .095f, center.y - s * .055f),
            size = Size(s * .19f, s * .22f),
            cornerRadius = androidx.compose.ui.geometry.CornerRadius(s * .09f),
        )
        drawRoundRect(
            color = White,
            topLeft = Offset(center.x - s * .29f, center.y + s * .015f),
            size = Size(s * .16f, s * .16f),
            cornerRadius = androidx.compose.ui.geometry.CornerRadius(s * .075f),
        )
        drawRoundRect(
            color = White,
            topLeft = Offset(center.x + s * .13f, center.y + s * .015f),
            size = Size(s * .16f, s * .16f),
            cornerRadius = androidx.compose.ui.geometry.CornerRadius(s * .075f),
        )
        drawCircle(color = Gold, radius = s * .035f, center = Offset(center.x + s * .27f, center.y - s * .27f))
    }
}

@Composable
fun DorehamiAvatar(name: String, size: Dp = 48.dp) {
    val initial = name.trim().firstOrNull()?.toString()?.uppercase() ?: "د"
    Surface(
        modifier = Modifier.size(size).border(1.dp, MaterialTheme.colorScheme.outline, CircleShape),
        shape = CircleShape,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(initial, fontSize = (size.value * .38f).sp, fontWeight = FontWeight.Bold)
        }
    }
}
