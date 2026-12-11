package ai.nuphos.android.ui.theme

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext

val LocalChatCanvas = staticCompositionLocalOf { ChatCanvasLight }
/** iOS `Theme.attention`: what waits on the reader, as a Bot's Task that needs input. */
val LocalAttention = staticCompositionLocalOf { AttentionLight }

val LocalAvatarForeground = androidx.compose.runtime.staticCompositionLocalOf { Color.White }
/** iOS `Theme.muted`: secondary words and marks, a step softer than `Theme.body` (the scheme's secondary). */
val LocalMuted = staticCompositionLocalOf { MutedLight }
val LocalAvatarGradient = androidx.compose.runtime.staticCompositionLocalOf { AvatarGradientLight }
/** Whether `NuphosTheme` is dark, for the few colours that differ by theme without a scheme role. */
val LocalDarkTheme = staticCompositionLocalOf { false }

private val LightScheme = lightColorScheme(
    primary = Color(0xFFB4530A),
    onPrimary = Color(0xFFFFF8EE),
    primaryContainer = Color(0xFFF9E8D2),
    onPrimaryContainer = Color(0xFF2A1C14),
    secondary = Color(0xFF5E4E42),
    onSecondary = Color(0xFFFFF8EE),
    secondaryContainer = Color(0xFFF0E6D6),
    onSecondaryContainer = Color(0xFF2A1C14),
    tertiary = Color(0xFFB83A0A),
    onTertiary = Color(0xFFFFF8EE),
    tertiaryContainer = Color(0xFFFBE3C2),
    onTertiaryContainer = Color(0xFF2A1C14),
    error = Color(0xFFB91C1C),
    onError = Color(0xFFFFF8EE),
    errorContainer = Color(0xFFFBE3E0),
    onErrorContainer = Color(0xFF7F1D1D),
    background = CanvasLight,
    onBackground = Color(0xFF2A1C14),
    surface = SurfaceLight,
    onSurface = Color(0xFF2A1C14),
    surfaceVariant = BubbleLight,
    onSurfaceVariant = Color(0xFF5E4E42),
    outline = Color(0xFF6B5A4D),
    outlineVariant = Color(0xFFEADFCF),
    surfaceContainerLowest = Color(0xFFFFFDF9),
    surfaceContainerLow = Color(0xFFFBF2E4),
    surfaceContainer = SurfaceLight,
    surfaceContainerHigh = BubbleLight,
    surfaceContainerHighest = Color(0xFFE6DAC6),
    inverseSurface = Color(0xFF2A1C14),
    inverseOnSurface = Color(0xFFFFF8EE),
    inversePrimary = Color(0xFFB4530A),
)

private val DarkScheme = darkColorScheme(
    primary = Color(0xFFF58A1F),
    onPrimary = Color(0xFF171A1D),
    primaryContainer = Color(0xFF4A2C0A),
    onPrimaryContainer = Color(0xFFF3F4F6),
    secondary = Color(0xFFAEB4BC),
    onSecondary = Color(0xFF171A1D),
    secondaryContainer = Color(0xFF282C31),
    onSecondaryContainer = Color(0xFFF3F4F6),
    tertiary = Color(0xFFF47A3F),
    onTertiary = Color(0xFF171A1D),
    tertiaryContainer = Color(0xFF4A2C0A),
    onTertiaryContainer = Color(0xFFF3F4F6),
    error = Color(0xFFF06757),
    onError = Color(0xFF171A1D),
    errorContainer = Color(0xFF5B1F18),
    onErrorContainer = Color(0xFFF3F4F6),
    background = CanvasDark,
    onBackground = Color(0xFFF3F4F6),
    surface = SurfaceDark,
    onSurface = Color(0xFFF3F4F6),
    surfaceVariant = BubbleDark,
    onSurfaceVariant = Color(0xFFAEB4BC),
    outline = Color(0xFF9AA1AA),
    outlineVariant = Color(0xFF32373D),
    surfaceContainerLowest = CanvasDark,
    surfaceContainerLow = SurfaceDark,
    surfaceContainer = Color(0xFF1D2024),
    surfaceContainerHigh = Color(0xFF23272B),
    surfaceContainerHighest = Color(0xFF30353B),
    inverseSurface = Color(0xFFF3F4F6),
    inverseOnSurface = Color(0xFF171A1D),
    inversePrimary = Color(0xFFF58A1F),
)

/**
 * App theme. Brand colors are fixed so Android matches iOS and Desktop;
 * [dynamicColor] (Material You wallpaper colors) is opt-in, because on
 * Android 12+ it replaced the whole palette with the wallpaper's hue.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun NuphosTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    dynamicColor: Boolean = false,
    content: @Composable () -> Unit,
) {
    val colorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            val context = LocalContext.current
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkScheme
        else -> LightScheme
    }

    MaterialExpressiveTheme(
        colorScheme = colorScheme,
        motionScheme = MotionScheme.expressive(),
        typography = NuphosTypography,
        shapes = NuphosShapes,
        content = { CompositionLocalProvider(
            LocalAttention provides if (darkTheme) AttentionDark else AttentionLight,
            LocalChatCanvas provides if (darkTheme) ChatCanvasDark else ChatCanvasLight,
            LocalAvatarGradient provides if (darkTheme) AvatarGradientDark else AvatarGradientLight,
            LocalAvatarForeground provides if (darkTheme) Color(0xFF1C1A17) else Color.White,
            LocalMuted provides if (darkTheme) MutedDark else MutedLight,
            LocalDarkTheme provides darkTheme,
            content = content,
        ) },
    )
}
