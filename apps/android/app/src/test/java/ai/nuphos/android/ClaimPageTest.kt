// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android

import ai.nuphos.android.ui.onboarding.BoxGeometry
import ai.nuphos.android.ui.onboarding.defaultBotName
import ai.nuphos.android.ui.onboarding.peelMask
import androidx.compose.ui.geometry.Offset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The claim page's pure pieces (#5679), as iOS `ClaimFlow` and `OnboardingBox`. */
class ClaimPageTest {
    @Test fun aFaceSuggestsItsName() {
        assertEquals("Berga", defaultBotName("berga"))
        assertEquals("Codaba", defaultBotName("codaba"))
    }

    @Test fun theStickerSpotSitsOnTheTurnedBoxFront() {
        val geometry = BoxGeometry(160.0, 1.0)
        val spot = geometry.frontPoint(0.8, 0.5)
        assertTrue(spot.x > geometry.frameWidth / 2 && spot.x < geometry.frameWidth)
        assertTrue(spot.y > geometry.frameHeight / 2 && spot.y < geometry.frameHeight)
    }

    @Test fun anUnpeeledStickerKeepsItsWholeSquare() {
        val kept = peelMask(42f, 0f, keep = true)
        for (corner in listOf(Offset.Zero, Offset(42f, 0f), Offset(42f, 42f), Offset(0f, 42f))) assertTrue(corner in kept)
        // Unpeeled, the flap folds down to the bottom-right corner alone.
        assertTrue(peelMask(42f, 0f, keep = false).all { it == Offset(42f, 42f) })
        assertEquals(3, peelMask(42f, 10f, keep = false).size)
    }
}
