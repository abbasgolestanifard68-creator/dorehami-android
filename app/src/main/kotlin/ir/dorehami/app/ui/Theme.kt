package ir.dorehami.app.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.shape.RoundedCornerShape

// هویت بصری دورهمی: زمردی، سرمه‌ای و زمینه‌های روشن؛ طلایی فقط برای تأکیدهای محدود
val Emerald = Color(0xFF168A63)
val EmeraldDark = Color(0xFF116149)
val EmeraldSoft = Color(0xFFE7F5EF)
val EmeraldWash = Color(0xFFF1F8F4)
val GoldSoft = Color(0xFFF5EFE3)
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

// سلسله‌مراتب تایپوگرافی فارسی؛ وزن‌ها و اندازه‌ها در کل برنامه یکسان می‌مانند.
private val DorehamiTypography = Typography(
    displaySmall = androidx.compose.ui.text.TextStyle(fontSize = 34.sp, lineHeight = 42.sp, fontWeight = FontWeight.ExtraBold),
    headlineMedium = androidx.compose.ui.text.TextStyle(fontSize = 28.sp, lineHeight = 36.sp, fontWeight = FontWeight.ExtraBold),
    headlineSmall = androidx.compose.ui.text.TextStyle(fontSize = 24.sp, lineHeight = 32.sp, fontWeight = FontWeight.Bold),
    titleLarge = androidx.compose.ui.text.TextStyle(fontSize = 20.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold),
    titleMedium = androidx.compose.ui.text.TextStyle(fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = androidx.compose.ui.text.TextStyle(fontSize = 16.sp, lineHeight = 26.sp),
    bodyMedium = androidx.compose.ui.text.TextStyle(fontSize = 14.sp, lineHeight = 22.sp),
    labelLarge = androidx.compose.ui.text.TextStyle(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold),
    titleSmall = androidx.compose.ui.text.TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold),
    bodySmall = androidx.compose.ui.text.TextStyle(fontSize = 12.sp, lineHeight = 19.sp),
    labelMedium = androidx.compose.ui.text.TextStyle(fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Medium),
    labelSmall = androidx.compose.ui.text.TextStyle(fontSize = 11.sp, lineHeight = 15.sp, fontWeight = FontWeight.Medium),
)

private val DorehamiShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

/** تم روشن و تاریک مطابق تنظیم سیستم دستگاه */
@Composable
fun DorehamiTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) Dark else Light,
        typography = DorehamiTypography,
        shapes = DorehamiShapes,
        content = content,
    )
}
