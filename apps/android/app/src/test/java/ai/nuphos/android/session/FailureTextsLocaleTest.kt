// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.AgentRuntime
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.RuntimeLogin
import ai.nuphos.android.data.RuntimeManagementTransport
import ai.nuphos.android.data.RuntimeTransport
import ai.nuphos.android.data.TransferDownloadGroup
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.ChannelAgent
import ai.nuphos.android.model.ComposerAttachment
import ai.nuphos.android.model.CredentialSelection
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.model.Team
import ai.nuphos.android.model.Words
import ai.nuphos.android.ui.agent.BotArchiveIssueDialog
import ai.nuphos.android.voice.Transcript
import ai.nuphos.android.voice.VoiceAccess
import ai.nuphos.android.voice.VoiceInput
import ai.nuphos.android.voice.VoiceServices
import ai.nuphos.android.voice.VoiceSettings
import ai.nuphos.android.voice.VoiceTake
import ai.nuphos.android.voice.WhisperTransport
import android.app.Application
import android.content.Context
import android.content.res.Configuration
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import java.io.File
import java.io.IOException
import java.util.Locale
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** What a person reads when something goes wrong follows the language of the app. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-xhdpi")
class FailureTextsLocaleTest {
    @get:Rule val compose = createEmptyComposeRule()
    private val app get() = ApplicationProvider.getApplicationContext<Application>()

    private val client = Http.client

    @After fun restore() {
        Words.context = null
        BotArchiveIssues.clearAll()
        AiAccess.clear()
        Http.client = client
    }

    private fun inLocale(tag: String): Context =
        app.createConfigurationContext(Configuration(app.resources.configuration).apply { setLocale(Locale.forLanguageTag(tag)) })

    /** [read] gives, in every language, the text of [id] in that language. */
    private fun follows(id: Int, read: suspend () -> String?) {
        val shown = listOf("en", "pt-BR", "ja", "ur").map { tag ->
            val context = inLocale(tag)
            Words.context = context
            runBlocking { read() }.also { assertEquals(tag, context.getString(id), it) }
        }
        assertEquals("each language has its own words", shown.size, shown.toSet().size)
    }

    private fun queue(failure: Exception) = ServerQueueStore({ true }, { true }, { true },
        { AgentChatApi.Queue(listOf(AgentChatApi.QueuedMessage("mine", true, "Waiting text")), null) }, { throw failure }, { throw failure })

    @Test fun theMessageQueue() {
        follows(R.string.fixed_queue_refresh_failed) {
            ServerQueueStore({ true }, { true }, { true }, { throw IOException() }, { error("unused") }, {}).also { it.refresh() }.error
        }
        follows(R.string.fixed_queue_message_gone) {
            queue(AgentChatApi.Conflict.Other("not_found", "already running", 404)).also { it.refresh(); it.take("mine") }.error
        }
        follows(R.string.fixed_queue_take_back_unconfirmed) { queue(IOException()).also { it.refresh(); it.take("mine") }.error }
        follows(R.string.fixed_queue_steering_unconfirmed) { queue(IOException()).also { it.refresh(); it.sendIntoTurn("mine") }.error }
    }

    private class Runtimes(val saved: AgentRuntime, val deleting: Boolean, val failure: Exception?) : RuntimeTransport, RuntimeManagementTransport {
        override suspend fun catalog() = listOf(saved)
        override suspend fun update(runtimeId: String, label: String?, status: String?): AgentRuntime {
            failure?.let { throw it }
            return saved.copy(label = label ?: saved.label)
        }
        override suspend fun remove(runtimeId: String) = deleting
        override suspend fun start(runtimeId: String): RuntimeLogin = error("unused")
        override suspend fun login(runtimeId: String): RuntimeLogin = error("unused")
        override suspend fun code(runtimeId: String, attemptId: String, code: String): RuntimeLogin = error("unused")
        override suspend fun cancel(runtimeId: String, attemptId: String) = error("unused")
    }

    private fun detail(deleting: Boolean = false, failure: Exception? = null, act: RuntimeDetailStore.() -> Unit): RuntimeDetailStore {
        lateinit var store: RuntimeDetailStore
        runTest {
            val runtime = AgentRuntime("saved", "codex", "Saved", "active", "managed")
            val api = Runtimes(runtime, deleting, failure)
            val selection = RuntimeSelections().bind("a", "t").also { it.saveCatalog(listOf(runtime)) }
            store = RuntimeDetailStore(api, api, this, { true }, { true }, selection, runtime.id, {})
            store.act()
            advanceUntilIdle()
        }
        return store
    }

    @Test fun theAiPage() {
        follows(R.string.fixed_runtime_result_unconfirmed) { detail(failure = IOException()) { rename("New") }.error }
        follows(R.string.fixed_runtime_updated) { detail { rename("New") }.message }
        follows(R.string.fixed_runtime_removal_requested) { detail(deleting = true) { remove() }.message }
        follows(R.string.fixed_runtime_disconnected) { detail { remove() }.message }
    }

    private class Take(val fails: Boolean) : VoiceTake {
        override fun start() { if (fails) throw IOException("no microphone") }
        override fun level() = 0f
        override fun stop(): File = File.createTempFile("take", ".m4a").apply { deleteOnExit() }
        override fun cancel() = Unit
    }

    private fun dictate(words: String = "", fails: Boolean = false): String? {
        var shown: String? = null
        runTest {
            val settings = object : VoiceSettings { override var prompt = "" }
            val transport = object : WhisperTransport {
                override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String) = Transcript(words, null)
            }
            val input = VoiceInput(VoiceServices(settings, transport, { Take(fails) }), backgroundScope, VoiceAccess("fixture-token", "A", { true })) { false }
            input.awaitingPermission(); input.permissionResult(true); input.finish(); runCurrent()
            shown = input.error
        }
        return shown
    }

    @Test fun voiceInput() {
        follows(R.string.fixed_recording_start_failed) { dictate(fails = true) }
        follows(R.string.fixed_no_speech) { dictate(" ") }
        follows(R.string.fixed_transcript_not_added) { dictate("hello") }
    }

    @Test fun aQuestionAskingForAnAccount() {
        val question = BotQuestion("agent", "Bot", InputRequest("q", "integration", "Which account?"))
        val inbox = OpenQuestions(object : OpenQuestions.Source {
            override suspend fun pending() = listOf(AgentConversation(sessionId = "agent", title = "Bot", isOwner = true, inputRequests = listOf(question.request)))
        })
        follows(R.string.onboarding_connector_no_credentials) {
            inbox.useOwn(listOf("github"), question, connected = null) { error("unused") }
            inbox.failures[question.id]
        }
        follows(R.string.fixed_credentials_not_asked) { inbox.select(CredentialSelection(), question); inbox.failures[question.id] }
    }

    @Test fun aChatThatDidNotLoadAndAPostThatFailed() {
        follows(R.string.mexerica_kept_needs_connection) {
            val offline = object : ChannelSession.Transport {
                override suspend fun detail(tail: Int) = throw IOException("offline")
                override suspend fun agents(): List<ChannelAgent> = emptyList()
                override suspend fun attachment(groupId: String): TransferDownloadGroup = error("unused")
                override suspend fun upload(attachments: List<ComposerAttachment>): String = error("unused")
                override suspend fun post(text: String, id: String, upload: String?, replyTo: String?) = error("unused")
            }
            ChannelSession("team", "chat", "Chat", offline).also { it.refresh(force = true) }.loadError
        }
        follows(R.string.mexerica_compact_connection) { ChannelSession.postFailureMessage(IOException("socket")) }
    }

    /** One object for the whole run of the app: it must not keep the language it was first read in. */
    @Test fun anAnswerThatCannotBeRead() =
        follows(R.string.fixed_response_unreadable) { NuphosApi.Failure.InvalidResponse.message }

    @Test fun theAiStatus() {
        fun status(json: String) = RuntimeObservation(JsonValue.parse(json)!!, 1.0).status(2.0)
        follows(R.string.fixed_runtime_status_reconnecting) { status("""{"state":"disconnected","schemaVersion":2}""") }
        follows(R.string.fixed_runtime_status_update_required) { status("""{"state":"active","schemaVersion":1}""") }
    }

    @Test fun aConnectorAuthorization() {
        fun answer(query: String) = (ConnectorCallback.validate("mexerica://linear-callback?$query",
            ConnectorPending("team", "linear", "abc", 1000), 1) as ConnectorReturn.Invalid).message
        follows(R.string.fixed_connector_return_invalid) { answer("state=other") }
        follows(R.string.fixed_connector_auth_incomplete) { answer("state=abc&error=denied") }
    }

    /** The report is kept from before the language changed: its title and its reason still agree, in the new language. */
    @Test fun anArchiveReportKeptThroughAChangeOfLanguage() {
        val token = "archive-locale"
        val team = Team("64b5f1c2e4b0a1d2c3e4f5a6", "Pomar", role = "ADMINISTRATOR", isOwner = true)
        Http.client = OkHttpClient.Builder().addInterceptor { throw IOException("offline") }.build()
        AiAccess.activate(token)
        AiAccess.grant(token)
        val store = AgentStore(token, app)
        store.acceptMemberships(listOf(team), team.id)
        BotArchiveIssues.put(token, BotArchiveIssues.Issue(team.id, "bot", "Nina", BotArchive.Result.NotChanged(BotArchive.RESTORED)), BotArchiveIssues.epoch)
        val texts = listOf(R.string.agent_chats_restored, R.string.fixed_bot_archive_restored)
        assertNotEquals(texts.map(inLocale("en")::getString), texts.map(inLocale("pt-BR")::getString))

        for ((qualifiers, tag) in listOf("+en-rUS" to "en", "+pt-rBR" to "pt-BR")) {
            RuntimeEnvironment.setQualifiers(qualifiers)
            val screen = Robolectric.buildActivity(ComponentActivity::class.java).setup()
            screen.get().setContent { BotArchiveIssueDialog(store) }
            compose.waitForIdle()
            texts.forEach { compose.onNodeWithText(inLocale(tag).getString(it)).assertExists() }
            screen.close()
        }
    }
}
