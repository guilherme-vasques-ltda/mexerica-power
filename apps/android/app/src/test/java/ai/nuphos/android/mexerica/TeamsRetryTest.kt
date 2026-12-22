package ai.nuphos.android.mexerica

import ai.nuphos.android.data.Http
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import android.content.Context
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/** MEP-1590: reading the teams again in the background leaves the screen as it is. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class TeamsRetryTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private lateinit var previous: OkHttpClient
    private val asked = Semaphore(0)
    private var answer = CountDownLatch(0)

    @Before fun offline() {
        previous = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            if (chain.request().url.encodedPath == "/teams") {
                asked.release()
                answer.await(5, TimeUnit.SECONDS)
            }
            throw IOException("offline")
        }.build()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
    }

    @After fun restore() {
        answer.countDown()
        Http.client = previous
        AiAccess.revoke()
    }

    private fun failedStore(): AgentStore {
        val store = AgentStore(TOKEN, context)
        runBlocking { store.loadTeams() }
        assertEquals(AgentStore.Phase.Failed, store.teamsPhase)
        asked.drainPermits()
        return store
    }

    private fun assertRetryKeepsTheScreen(retry: suspend (AgentStore) -> Unit) {
        val store = failedStore()
        answer = CountDownLatch(1)
        runBlocking { retry(store) }
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("the teams are asked for again", true, asked.tryAcquire(5, TimeUnit.SECONDS))
        assertNotEquals(AgentStore.Phase.Loading, store.teamsPhase)
    }

    @Test fun theListsOwnRetryKeepsTheScreen() = assertRetryKeepsTheScreen { it.reload() }

    @Test fun comingBackToTheAppKeepsTheScreen() = assertRetryKeepsTheScreen { it.refreshOnResume() }

    @Test fun theFirstReadStillShowsTheLoadingScreen() {
        val store = AgentStore(TOKEN, context)
        answer = CountDownLatch(1)
        val phases = mutableListOf<AgentStore.Phase>()
        Thread {
            asked.tryAcquire(5, TimeUnit.SECONDS)
            phases += store.teamsPhase
            answer.countDown()
        }.apply {
            start()
            runBlocking { store.loadTeams() }
            join()
        }
        assertEquals(listOf(AgentStore.Phase.Loading), phases)
    }

    private companion object {
        const val TOKEN = "fixture-teams-retry"
    }
}
