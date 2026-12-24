package pl.entervive.lumaire.core.design

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object LumaireColors {
    val CinemaBlack = Color(0xFF050505)
    val CinemaSurface = Color(0xFF111114)
    val CinemaRaised = Color(0xFF18181D)
    val CinemaPanel = Color(0xFF0B0B0E)
    val CinemaAmber = Color(0xFFF2A93B)
    val CinemaAmberHover = Color(0xFFF5B95B)
    val CinemaInk = Color(0xFFF5F5F7)
    val CinemaInkSecondary = Color(0xFFB4B7BF)
    val CinemaMuted = Color(0xFF9CA3AF)
    val CinemaDim = Color(0xFF71717A)
    val CinemaBorder = Color(0x1AFFFFFF)
    val CinemaBorderStrong = Color(0x2EFFFFFF)
    val Danger = Color(0xFFFB7185)
    val Success = Color(0xFF34D399)
}

private val LumaireDarkScheme = darkColorScheme(
    primary = LumaireColors.CinemaAmber,
    onPrimary = LumaireColors.CinemaBlack,
    primaryContainer = Color(0xFF33230A),
    onPrimaryContainer = LumaireColors.CinemaAmberHover,
    secondary = LumaireColors.CinemaRaised,
    onSecondary = LumaireColors.CinemaInk,
    background = LumaireColors.CinemaBlack,
    onBackground = LumaireColors.CinemaInk,
    surface = LumaireColors.CinemaSurface,
    onSurface = LumaireColors.CinemaInk,
    surfaceVariant = LumaireColors.CinemaRaised,
    onSurfaceVariant = LumaireColors.CinemaMuted,
    outline = LumaireColors.CinemaBorderStrong,
    outlineVariant = LumaireColors.CinemaBorder,
    error = LumaireColors.Danger,
    onError = LumaireColors.CinemaBlack,
)

val LumaireTypography = Typography(
    displayLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 44.sp,
        lineHeight = 48.sp,
        letterSpacing = (-0.8).sp,
    ),
    displayMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 34.sp,
        lineHeight = 38.sp,
        letterSpacing = (-0.5).sp,
    ),
    headlineLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 28.sp,
        lineHeight = 34.sp,
        letterSpacing = (-0.3).sp,
    ),
    headlineMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 22.sp,
        lineHeight = 28.sp,
        letterSpacing = (-0.2).sp,
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 18.sp,
        lineHeight = 24.sp,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 15.sp,
        lineHeight = 20.sp,
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 15.sp,
        lineHeight = 22.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
        lineHeight = 19.sp,
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 13.sp,
        lineHeight = 18.sp,
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 14.sp,
    ),
)

@Composable
fun LumaireTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = LumaireDarkScheme,
        typography = LumaireTypography,
        content = content,
    )
}
