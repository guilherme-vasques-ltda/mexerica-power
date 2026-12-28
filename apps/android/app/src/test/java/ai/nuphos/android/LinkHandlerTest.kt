package ai.nuphos.android

import ai.nuphos.android.phone.PhoneRuntimeBundle
import ai.nuphos.android.ui.chat.rememberLinkHandler
import android.app.Application
import android.content.Context
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.navigation.compose.rememberNavController
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowToast

/** A tapped link that no installed app handles, as a phone number on a tablet, is said so instead of ending the app. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = NuphosApplication::class, qualifiers = "en-rUS",
    instrumentedPackages = ["ai.nuphos.android.phone"], shadows = [LinkHandlerTest.NoBundledRuntime::class])
class LinkHandlerTest {
    /** The JVM has no native library directory, where the phone's own runtime is looked for. */
    @Implements(PhoneRuntimeBundle::class)
    class NoBundledRuntime {
        @Suppress("FunctionName", "UNUSED_PARAMETER")
        @Implementation fun __constructor__(context: Context) = Unit
        @Implementation fun getAvailable(): Boolean = false
    }

    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test fun aLinkNoAppHandlesSaysItCouldNotBeOpened() {
        // Robolectric starts any activity unless told to look for one that handles it.
        shadowOf(compose.activity.applicationContext as Application).checkActivities(true)
        lateinit var open: (String) -> Unit
        compose.setContent { open = rememberLinkHandler(rememberNavController()) }
        compose.waitForIdle()

        compose.runOnUiThread { open("tel:+1-555-0100") }

        assertEquals(compose.activity.getString(R.string.mexerica_about_open_failed), ShadowToast.getTextOfLatestToast())
    }
}
