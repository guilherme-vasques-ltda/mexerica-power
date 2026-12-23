// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.theme

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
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

val LocalAvatarForeground = staticCompositionLocalOf { Color.White }
/** iOS `Theme.muted`: secondary words and marks, a step softer than `Theme.body` (the scheme's secondary). */
val LocalMuted = staticCompositionLocalOf { MutedLight }
val LocalAvatarGradient = staticCompositionLocalOf { AvatarGradientLight }
/** Whether `NuphosTheme` is dark, for the few colours that differ by theme without a scheme role. */
val LocalDarkTheme = staticCompositionLocalOf { false }

internal val LightScheme = lightColorScheme(
    primary = Color(0xFFB4530A),
    onPrimary = Color(0xFFFFF8EE),
    primaryContainer = Color(0xFFFEECE4),
    onPrimaryContainer = Color(0xFF242424),
    secondary = Color(0xFF494B4E),
    onSecondary = Color(0xFFFFF8EE),
    secondaryContainer = Color(0xFFEEEFF1),
    onSecondaryContainer = Color(0xFF242424),
    tertiary = Color(0xFFB83A0A),
    onTertiary = Color(0xFFFFF8EE),
    tertiaryContainer = Color(0xFFFBE3C2),
    onTertiaryContainer = Color(0xFF242424),
    error = Color(0xFFB91C1C),
    onError = Color(0xFFFFF8EE),
    errorContainer = Color(0xFFFBE3E0),
    onErrorContainer = Color(0xFF7F1D1D),
    background = CanvasLight,
    onBackground = Color(0xFF242424),
    surface = SurfaceLight,
    onSurface = Color(0xFF242424),
    surfaceVariant = BubbleLight,
    onSurfaceVariant = Color(0xFF494B4E),
    outline = Color(0xFF5E6064),
    outlineVariant = Color(0xFFDCDDE0),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFF9FAFB),
    surfaceContainer = SurfaceLight,
    surfaceContainerHigh = BubbleLight,
    surfaceContainerHighest = Color(0xFFE9EBED),
    inverseSurface = Color(0xFF242424),
    inverseOnSurface = Color(0xFFFFF8EE),
    inversePrimary = Color(0xFFB4530A),
)

internal val DarkScheme = darkColorScheme(
    primary = Color(0xFFF2F3F5),
    onPrimary = Color(0xFF151618),
    primaryContainer = Color(0xFF2A2C30),
    onPrimaryContainer = Color(0xFFF2F3F5),
    secondary = Color(0xFFB4B7BD),
    onSecondary = Color(0xFF151618),
    secondaryContainer = Color(0xFF2A2C30),
    onSecondaryContainer = Color(0xFFF2F3F5),
    tertiary = Color(0xFFF0A35E),
    onTertiary = Color(0xFF151618),
    tertiaryContainer = Color(0xFF3A2A1B),
    onTertiaryContainer = Color(0xFFF2F3F5),
    error = Color(0xFFF06757),
    onError = Color(0xFF151618),
    errorContainer = Color(0xFF5B1F18),
    onErrorContainer = Color(0xFFF2F3F5),
    background = CanvasDark,
    onBackground = Color(0xFFF2F3F5),
    surface = SurfaceDark,
    onSurface = Color(0xFFF2F3F5),
    surfaceVariant = BubbleDark,
    onSurfaceVariant = Color(0xFFB4B7BD),
    outline = Color(0xFFA0A3AA),
    outlineVariant = Color(0xFF34363B),
    surfaceContainerLowest = SunkenDark,
    surfaceContainerLow = SurfaceLowDark,
    surfaceContainer = Color(0xFF1F2124),
    surfaceContainerHigh = Color(0xFF25272A),
    surfaceContainerHighest = Color(0xFF34363B),
    inverseSurface = Color(0xFFF2F3F5),
    inverseOnSurface = Color(0xFF151618),
    inversePrimary = Color(0xFFB4530A),
)

/**
 * Single Android app theme aligned with `packages/design-tokens` and iOS `Theme`.
 *
 * New screens should style directly with [MaterialTheme.colorScheme], [MaterialTheme.shapes], and
 * [MaterialTheme.typography] so they automatically inherit the Mexerica palette (neutral light, Grafite dark), corner radii, and
 * typography scale. [dynamicColor] (Material You wallpaper colors) remains opt-in so Android
 * stays visually consistent with iOS and Desktop by default.
 */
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

    MaterialTheme(
        colorScheme = colorScheme,
        typography = NuphosTypography,
        shapes = NuphosShapes,
        content = {
            CompositionLocalProvider(
                LocalAttention provides if (darkTheme) AttentionDark else AttentionLight,
                LocalChatCanvas provides if (darkTheme) ChatCanvasDark else ChatCanvasLight,
                LocalAvatarGradient provides if (darkTheme) AvatarGradientDark else AvatarGradientLight,
                LocalAvatarForeground provides if (darkTheme) BrandLight else Color.White,
                LocalMuted provides if (darkTheme) MutedDark else MutedLight,
                LocalDarkTheme provides darkTheme,
                content = content,
            )
        },
    )
}
