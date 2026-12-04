package ai.nuphos.android.notifications

import org.junit.Assert.assertEquals
import org.junit.Test

class PushRegistrationBundleIdTest {
    // PUT /push/devices on a server one version behind (before MEP-9) accepts only this Android id.
    private val acceptedByPreviousServer = setOf("ai.nuphos.android")

    @Test fun registrationUsesTheIdThePreviousServerAccepts() {
        assertEquals(true, PUSH_REGISTRATION_BUNDLE_ID in acceptedByPreviousServer)
    }
}
