package ir.dorehami.app.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// هویت بصری دورهمی: زمردی، سرمه‌ای و زمینه‌های روشن؛ طلایی فقط برای تأکیدهای محدود
val Emerald = Color(0xFF168A63)
val EmeraldDark = Color(0xFF116149)
val EmeraldSoft = Color(0xFFE7F5EF)
val Navy = Color(0xFF172B4D)
val DeepNavy = Color(0xFF10213A)
val White = Color(0xFFFFFFFF)
val AppBackground = Color(0xFFF5F8F6)
val SurfaceSoft = Color(0xFFEEF3F0)
val TextMuted = Color(0xFF718078)
val BorderSoft = Color(0xFFE2EAE5)
val Gold = Color(0xFFC9A96E)
val Danger = Color(0xFFD94B4B)

private val Light = lightColorScheme(
    primary = Emerald,
    onPrimary = White,
    primaryContainer = EmeraldSoft,
    onPrimaryContainer = EmeraldDark,
    secondary = Navy,
    onSecondary = White,
    tertiary = Gold,
    background = AppBackground,
    onBackground = Navy,
    surface = White,
    onSurface = Navy,
    surfaceVariant = SurfaceSoft,
    onSurfaceVariant = TextMuted,
    outline = BorderSoft,
    error = Danger,
)

private val Dark = darkColorScheme(
    primary = Color(0xFF42B98C),
    onPrimary = DeepNavy,
    primaryContainer = Color(0xFF174B3B),
    onPrimaryContainer = Color(0xFFD5F4E6),
    secondary = Color(0xFFB7C8E2),
    onSecondary = DeepNavy,
    tertiary = Gold,
    background = Color(0xFF0D192B),
    onBackground = Color(0xFFF3F7F5),
    surface = Color(0xFF14243B),
    onSurface = Color(0xFFF3F7F5),
    surfaceVariant = Color(0xFF20334C),
    onSurfaceVariant = Color(0xFFB4C1BD),
    outline = Color(0xFF344A60),
    error = Color(0xFFFF7777),
)

/** تم روشن و تاریک مطابق تنظیم سیستم دستگاه */
@Composable
fun DorehamiTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) Dark else Light,
        content = content,
    )
}
