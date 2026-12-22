// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb

/**
 * Semantic color tokens mirrored from `packages/design-tokens/src/tokens.mjs` and
 * `apps/ios/Shared/Theme.swift`.
 *
 * Screens should consume colors through [androidx.compose.material3.MaterialTheme.colorScheme]
 * (or [LocalAttention], [LocalMuted], [LocalChatCanvas], and [IosColor] for semantic roles not
 * covered by Material 3) rather than hardcoding hex values.
 */

// Ink & actions (`text.*`, `action.primary`)
val BrandLight = Color(0xFF242424)
val BrandDark = Color(0xFFF2F0EC)
val BodyLight = Color(0xFF494B4E)
val BodyDark = Color(0xFFAEB4BC)
val MutedLight = Color(0xFF494B4E)
val MutedDark = Color(0xFFAEB4BC)
val InverseInkLight = Color(0xFFFFF8EE)
val InverseInkDark = Color(0xFF171A1D)
val BrandTextLight = Color(0xFF2F4F7F)
val BrandTextDark = Color(0xFF7C9CCB)
val AvatarGradientLight = listOf(Color(0xFF5E6064), BrandLight)
val AvatarGradientDark = listOf(Color(0xFFB8B4AD), BrandDark)

// Neutral light surfaces, slate dark (`surface.canvas`, `surface.sheet`, `surface.raised`, `surface.sunken`)
val CanvasLight = Color(0xFFF4F5F6)
val CanvasDark = Color(0xFF0F1113)
val SurfaceLight = Color(0xFFFFFFFF)
val SurfaceDark = Color(0xFF171A1D)
val RaisedLight = Color(0xFFFFFFFF)
val RaisedDark = Color(0xFF1D2024)
val SunkenDark = Color(0xFF0B0D0F)
val SurfaceLowDark = Color(0xFF1A1D21)
/** iOS `Theme.chatCanvas` aliases `Theme.surface` (`surface.sheet`). */
val ChatCanvasLight = SurfaceLight
val ChatCanvasDark = SurfaceDark
val BubbleLight = Color(0xFFEEEFF1)
val BubbleDark = Color(0xFF282C31)

// Control strokes (`line.control`)
val LineControlLight = Color(0xFFDCDDE0)
val LineControlDark = Color(0xFF32373D)

// Status (`status.success`, `status.warning`, `status.danger`, `status.attention`)
/** iOS `Theme.success`. */
val SuccessLight = Color(0xFF3A7023)
val SuccessDark = Color(0xFF7DBB5B)
val WarningLight = Color(0xFFA04606)
val WarningDark = Color(0xFFF5A623)
/** Shared danger/destructive red (`status.danger` in packages/design-tokens). */
val DangerLight = Color(0xFFB91C1C)
val DangerDark = Color(0xFFF06757)
/** iOS `Theme.attention`. */
val AttentionLight = Color(0xFFB83A0A)
val AttentionDark = Color(0xFFF47A3F)

// A row's swipe button, under white (`text.tertiary` light, `surface.hover` dark)
val SwipeActionLight = Color(0xFF5E6064)
val SwipeActionDark = Color(0xFF30353B)

/**
 * Colors from `packages/design-tokens` (`tokens.mjs`): neutral surfaces and burnt-orange action in
 * light, slate surfaces and brand orange in dark. The characters a Bot wears are drawn for light
 * discs, so the tints below stay light in the dark theme.
 */
private val AvatarBackgrounds = mapOf(
    "sand" to Color(0xFFF2E7D3), "peach" to Color(0xFFF8DCCB), "rose" to Color(0xFFF6D5DE), "lilac" to Color(0xFFE5DCF5),
    "sky" to Color(0xFFD6E6F7), "mint" to Color(0xFFD3EEDF), "sage" to Color(0xFFE1E9D1), "slate" to Color(0xFFE1E4EA),
)

/** Swatch order in Edit Bot, matching iOS `EditBotSheet.tints` (`"none"` then tints sorted by hex). */
val AvatarBackgroundOrder: List<String> = listOf("none") +
    AvatarBackgrounds.entries.sortedBy { it.value.toArgb() and 0xFFFFFF }.map { it.key }

/** The disc behind a Bot's character; none, unset or a tint this build doesn't know is white. */
fun avatarBackground(name: String?): Color = name?.let { AvatarBackgrounds[it] } ?: Color.White
