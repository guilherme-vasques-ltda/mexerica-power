package ai.nuphos.android.mexerica.deviceapps

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** MEP-1615: the person's devices and what each can connect, read only. Fictitious devices. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class AccountDevicesTest {
    @get:Rule val compose = createComposeRule()

    private val asked = mutableListOf<Pair<String, List<Pair<String, String>>>>()

    private fun api(answer: () -> String) = AccountDevicesApi { path, query -> asked += path to query; answer() }

    private val list = """{"devices":[
        {"deviceId":"mac","label":"Studio","platform":"macos","online":true},
        {"deviceId":"pc","label":"PC","platform":"windows","online":false,"apps":[]},
        {"deviceId":"ios_1","label":"iPhone","platform":"ios","apps":["calendar","messages"]},
        {"deviceId":"ios_2","label":"New iPhone","platform":"ios","apps":["messages"]},
        {"deviceId":"android_1","platform":"android","current":true,"apps":[]}]}"""

    @Test fun onlyAServerThatAnnouncesTheListOffersIt() = runTest {
        assertTrue(api { """{"deviceApps":{"version":1,"accountDevices":1}}""" }.offered())
        for (older in listOf("{}", """{"deviceApps":{"version":1}}""", """{"deviceApps":{"accountDevices":2}}""")) {
            assertFalse(older, api { older }.offered())
        }
        assertFalse(api { throw AgentChatApi.Conflict.Other("not_found", "", 404) }.offered())
    }

    @Test fun theListPutsThisDeviceFirstAndKeepsNoneApartFromNotVerified() = runTest {
        val devices = api { list }.list("team1")
        assertEquals(listOf("agent/mexerica-device-apps/account-devices" to listOf("teamId" to "team1")), asked)
        assertEquals(listOf("android_1", "mac", "pc", "ios_1", "ios_2"), devices.map { it.id })
        assertEquals(listOf(emptyList(), null, emptyList(), listOf("calendar"), null), devices.map { it.apps })
        assertEquals("Android", devices.first().name)
    }

    @Test fun aMalformedListIsAFailureNotAnEmptyOne() = runTest {
        assertEquals(emptyList<AccountDevice>(), api { """{"devices":[]}""" }.list("team1"))
        for (bad in listOf("", "{}", """{"devices":[{"platform":"ios"}]}""", """{"devices":[{"deviceId":"a","platform":"ios","apps":"calendar"}]}""")) {
            try {
                api { bad }.list("team1")
                fail("read as a list: $bad")
            } catch (_: NuphosApi.Failure.InvalidResponse) {
            }
        }
    }

    @Test fun eachDeviceSaysWhatItCanConnect() = runTest {
        val devices = api { list }.list("team1")
        compose.setContent { NuphosTheme { AccountDevicesContent(AccountDevicesLoad.Ready(devices)) {} } }
        compose.onNodeWithText("Can connect: Calendar").assertIsDisplayed()
        compose.onAllNodesWithText("No compatible apps.").assertCountEquals(2)
        compose.onAllNodesWithText("Could not verify compatible apps.").assertCountEquals(2)
        compose.onNodeWithText("This device").assertIsDisplayed()
    }

    @Test fun aFailedReadSaysSoAndRetries() {
        var retries = 0
        compose.setContent { NuphosTheme { AccountDevicesContent(AccountDevicesLoad.Failed) { retries++ } } }
        compose.onNodeWithText("Could not load devices.").assertIsDisplayed()
        compose.onAllNodesWithText("No compatible apps.").assertCountEquals(0)
        compose.onNodeWithText("Retry").performClick()
        assertEquals(1, retries)
    }
}
