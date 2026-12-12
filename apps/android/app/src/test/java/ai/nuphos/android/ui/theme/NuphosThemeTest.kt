// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.max
import kotlin.math.min

class NuphosThemeTest {

    private fun contrastRatio(a: Color, b: Color): Float {
        val la = a.luminance()
        val lb = b.luminance()
        return (max(la, lb) + 0.05f) / (min(la, lb) + 0.05f)
    }

    @Test
    fun lightSchemeMatchesWarmDesignTokens() {
        assertEquals(Color(0xFFF3E9DA), LightScheme.background)
        assertEquals(Color(0xFFFFF8EE), LightScheme.surface)
        assertEquals(Color(0xFFFFFDF9), LightScheme.surfaceContainerLowest)
        assertEquals(Color(0xFFF0E6D6), LightScheme.surfaceVariant)
        assertEquals(Color(0xFFF0E6D6), LightScheme.surfaceContainerHigh)
        assertEquals(Color(0xFFB4530A), LightScheme.primary)
        assertEquals(Color(0xFF2A1C14), LightScheme.onBackground)
        assertEquals(Color(0xFF2A1C14), LightScheme.onSurface)
        assertEquals(Color(0xFF5E4E42), LightScheme.secondary)
        assertEquals(Color(0xFF5E4E42), LightScheme.onSurfaceVariant)
        assertEquals(Color(0xFF6B5A4D), LightScheme.outline)
        assertEquals(Color(0xFFEADFCF), LightScheme.outlineVariant)
        assertEquals(Color(0xFFB91C1C), LightScheme.error)
        assertEquals(ChatCanvasLight, LightScheme.surface)
    }

    @Test
    fun darkSchemeMatchesWarmDesignTokensAndSeparatesSurfaceContainers() {
        assertEquals(Color(0xFF0F1113), DarkScheme.background)
        assertEquals(Color(0xFF171A1D), DarkScheme.surface)
        assertEquals(Color(0xFF0B0D0F), DarkScheme.surfaceContainerLowest)
        assertEquals(Color(0xFF1A1D21), DarkScheme.surfaceContainerLow)
        assertEquals(Color(0xFF1D2024), DarkScheme.surfaceContainer)
        assertEquals(Color(0xFF282C31), DarkScheme.surfaceVariant)
        assertEquals(Color(0xFF23272B), DarkScheme.surfaceContainerHigh)
        assertEquals(Color(0xFFF58A1F), DarkScheme.primary)
        assertEquals(Color(0xFFF3F4F6), DarkScheme.onBackground)
        assertEquals(Color(0xFFF3F4F6), DarkScheme.onSurface)
        assertEquals(Color(0xFFAEB4BC), DarkScheme.secondary)
        assertEquals(Color(0xFFAEB4BC), DarkScheme.onSurfaceVariant)
        assertEquals(Color(0xFF9AA1AA), DarkScheme.outline)
        assertEquals(Color(0xFF32373D), DarkScheme.outlineVariant)
        assertEquals(Color(0xFFF06757), DarkScheme.error)
        assertEquals(ChatCanvasDark, DarkScheme.surface)

        // Regression guard: surface and surfaceContainer must stay visually distinct in dark mode
        // so containers drawn on `surface` (such as Tasks runtime circles) never disappear.
        assertNotEquals(DarkScheme.surface, DarkScheme.surfaceContainer)
        val ladder = listOf(
            DarkScheme.surfaceContainerLowest,
            DarkScheme.background,
            DarkScheme.surface,
            DarkScheme.surfaceContainerLow,
            DarkScheme.surfaceContainer,
            DarkScheme.surfaceContainerHigh,
            DarkScheme.surfaceContainerHighest,
            DarkScheme.outlineVariant,
        )
        assertEquals("Dark surface ladder tiers must be unique", ladder.size, ladder.toSet().size)
        for (i in 0 until ladder.lastIndex) {
            assertTrue(
                "Dark ladder tier $i should be darker than tier ${i + 1}",
                ladder[i].luminance() < ladder[i + 1].luminance(),
            )
        }
    }

    @Test
    fun errorColorsHaveAccessibleContrastAndDropPastelPink() {
        assertNotEquals(Color(0xFFFFB4AB), DarkScheme.error)
        assertTrue(
            "Light error text on surface should meet WCAG AA",
            contrastRatio(LightScheme.error, LightScheme.surface) >= 4.5f,
        )
        assertTrue(
            "Light onError on error badge should meet WCAG AA",
            contrastRatio(LightScheme.onError, LightScheme.error) >= 4.5f,
        )
        assertTrue(
            "Dark error text on surface should meet WCAG AA",
            contrastRatio(DarkScheme.error, DarkScheme.surface) >= 4.5f,
        )
        assertTrue(
            "Dark error text on sunken surface should meet WCAG AA",
            contrastRatio(DarkScheme.error, DarkScheme.surfaceVariant) >= 4.5f,
        )
        assertTrue(
            "Dark onError on error badge should meet WCAG AA",
            contrastRatio(DarkScheme.onError, DarkScheme.error) >= 4.5f,
        )
    }

    @Test
    fun shapesAlignWithSingleIosCornerScale() {
        assertEquals(RoundedCornerShape(8.dp), NuphosShapes.extraSmall)
        assertEquals(NuphosRadius.button, NuphosShapes.small)
        assertEquals(NuphosRadius.card, NuphosShapes.medium)
        assertEquals(NuphosRadius.card, NuphosShapes.large)
        assertEquals(RoundedCornerShape(20.dp), NuphosShapes.extraLarge)
    }

    @Test
    fun typographyUsesTightNeutralTracking() {
        val neutralStyles = listOf(
            NuphosTypography.headlineSmall,
            NuphosTypography.titleLarge,
            NuphosTypography.titleMedium,
            NuphosTypography.titleSmall,
            NuphosTypography.bodyLarge,
            NuphosTypography.bodyMedium,
            NuphosTypography.bodySmall,
            NuphosTypography.labelLarge,
            NuphosTypography.labelMedium,
            NuphosTypography.labelSmall,
        )
        for (style in neutralStyles) {
            assertEquals(0.sp, style.letterSpacing)
        }
    }
}
