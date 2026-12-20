package ai.nuphos.android

import ai.nuphos.android.ui.chat.composerReturnSends
import ai.nuphos.android.mexerica.compose.ComposerSendKeyMode
import androidx.compose.ui.input.key.Key
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertEquals
import org.junit.Test

/** A hardware Return sends, as iOS ComposerReturn does; everything else keeps editing. */
class ComposerReturnTest {
    @Test fun multilineModeUsesControlAndNeverSteers() {
        val mode = ComposerSendKeyMode.EnterForNewline
        assertFalse(composerReturnSends(Key.Enter, false, true, false, mode))
        assertTrue(composerReturnSends(Key.Enter, false, true, false, mode, ctrl = true))
        assertTrue(composerReturnSends(Key.NumPadEnter, false, true, false, mode, ctrl = true))
        assertFalse(composerReturnSends(Key.Enter, false, false, false, mode, ctrl = true))
        assertFalse(composerReturnSends(Key.Enter, false, true, true, mode, ctrl = true))
        assertFalse(composerReturnSends(Key.Enter, true, true, false, mode, ctrl = true))
        assertFalse(composerReturnSends(Key.Enter, false, true, false, mode, ctrl = true, alt = true))
        assertFalse(composerReturnSends(Key.Enter, false, true, false, mode, ctrl = true, meta = true))
        assertTrue(mode.queueOnly)
        assertFalse(ComposerSendKeyMode.EnterToSend.queueOnly)
    }

    @Test fun unknownStoredValuesKeepLegacyReturn() {
        assertEquals(ComposerSendKeyMode.EnterToSend, ComposerSendKeyMode.read(null))
        assertEquals(ComposerSendKeyMode.EnterToSend, ComposerSendKeyMode.read("other"))
        assertEquals(ComposerSendKeyMode.EnterForNewline, ComposerSendKeyMode.read("enter-for-newline"))
    }

    @Test fun hardwareReturnAndKeypadEnterSend() {
        assertTrue(composerReturnSends(Key.Enter, shift = false, hardware = true, composing = false))
        assertTrue(composerReturnSends(Key.NumPadEnter, shift = false, hardware = true, composing = false))
    }

    @Test fun shiftReturnBreaksTheLine() {
        assertFalse(composerReturnSends(Key.Enter, shift = true, hardware = true, composing = false))
    }

    @Test fun onScreenKeyboardReturnIsLeftToTheField() {
        assertFalse(composerReturnSends(Key.Enter, shift = false, hardware = false, composing = false))
    }

    @Test fun returnThatCommitsAnImeCompositionDoesNotSend() {
        assertFalse(composerReturnSends(Key.Enter, shift = false, hardware = true, composing = true))
    }

    @Test fun otherKeysNeverSend() {
        assertFalse(composerReturnSends(Key.A, shift = false, hardware = true, composing = false))
        assertFalse(composerReturnSends(Key.Tab, shift = false, hardware = true, composing = false))
    }
}
