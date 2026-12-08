package ai.nuphos.android.mexerica

import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class MexericaChannelWakeTest {
    @Test fun resumingIsOff() = assertFalse(MexericaChannelWake.ENABLED)

    @Test fun anOwnedPausedBotFindsNoComputerToResume() =
        assertNull(MexericaChannelWake.pausedBox("offline", owns = true, runtimeId = "rt", runtimes = null, devices = null))
}
