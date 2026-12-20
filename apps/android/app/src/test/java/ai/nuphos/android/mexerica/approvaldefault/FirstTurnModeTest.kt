package ai.nuphos.android.mexerica.approvaldefault

import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.SseEvent
import ai.nuphos.android.model.ComposerSubmission
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.PermissionMode
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.session.RuntimeObservation
import androidx.compose.runtime.MutableState
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** MEP-1429: a first turn in Full Access nobody picked asks the server again; Stop meanwhile keeps it from going out. */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class FirstTurnModeTest {
    private val posts = mutableListOf<String>()
    private val transcripts = mutableListOf<List<ai.nuphos.android.model.ChatMessage>>()

    @Suppress("UNCHECKED_CAST")
    private fun state(session: ChatSession, name: String, value: Any?) {
        (ChatSession::class.java.getDeclaredField("${name}\$delegate").also { it.isAccessible = true }.get(session) as MutableState<Any?>).value = value
    }
    private fun send(session: ChatSession, text: String) =
        ChatSession::class.java.getDeclaredMethod("sendPrepared", ComposerSubmission::class.java, ChatPart::class.java)
            .also { it.isAccessible = true }.invoke(session, ComposerSubmission(text), null) as Boolean

    @Before fun reset() { Dispatchers.setMain(Dispatchers.Unconfined) }
    @After fun clean() { Dispatchers.resetMain() }

    private fun chat(runtime: String? = "openab", write: suspend () -> Unit = {}, confirm: suspend () -> PermissionMode): ChatSession {
        val observation = """{"schemaVersion":2,"phase":"idle","actions":{"send":true,"reply":false,"steer":false}}"""
        val detail = AgentConversationDetail(agentRuntime = runtime, isOwner = true, runtimeState = JsonValue.parse(observation))
        val chat = ChatSession("synthetic-token", "team", aiAllowed = { true }, readDetail = { _, _, _ -> detail }, readEvents = { request ->
            synchronized(posts) { posts += okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8() }
            flow<SseEvent> { awaitCancellation() }
        }, writeTranscript = { _, _, _, _, messages, _ -> synchronized(transcripts) { transcripts += messages }; write(); null })
        state(chat, "loaded", true); state(chat, "agentRuntime", runtime)
        state(chat, "runtimeObservation", RuntimeObservation(JsonValue.parse(observation)!!, RuntimeObservation.now()))
        chat.presetPermissionMode(PermissionMode.Bypass)
        chat.confirmFirstMode = confirm
        return chat
    }

    @Test fun stopWhileTheServerIsAskedKeepsTheFirstTurnFromGoingOut() = runBlocking {
        val answer = CompletableDeferred<PermissionMode>()
        val chat = chat { answer.await() }
        try {
            assertTrue(send(chat, "oi"))
            withTimeout(5_000) { while (!chat.canCancel) delay(10) }
            chat.stop()
            answer.complete(PermissionMode.Bypass)
            withTimeout(5_000) { while (chat.rejectedSubmission == null) delay(10) }
            delay(100)
            assertEquals(emptyList<String>(), posts)
            assertTrue(chat.messages.isEmpty())
            assertNotNull(chat.rejectedSubmission)
            assertTrue(!chat.isStreaming)
        } finally { chat.disposeForConsent() }
    }

    @Test fun stopInANewConversationWritesNothingToTheServer() = runBlocking {
        val answer = CompletableDeferred<PermissionMode>()
        val chat = chat(runtime = null) { answer.await() }
        try {
            assertTrue(send(chat, "oi"))
            withTimeout(5_000) { while (!chat.canCancel) delay(10) }
            chat.stop()
            answer.complete(PermissionMode.Bypass)
            withTimeout(5_000) { while (chat.rejectedSubmission == null) delay(10) }
            delay(100)
            assertEquals(emptyList<List<ai.nuphos.android.model.ChatMessage>>(), transcripts)
            assertEquals(emptyList<String>(), posts)
            assertTrue(chat.messages.isEmpty())
        } finally { chat.disposeForConsent() }
    }

    @Test fun stopWhileTheTranscriptIsSavedKeepsTheFirstTurnFromGoingOut() = runBlocking {
        val put = CompletableDeferred<Unit>()
        val chat = chat(runtime = null, write = { put.await() }) { PermissionMode.Bypass }
        try {
            assertTrue(send(chat, "oi"))
            withTimeout(5_000) { while (synchronized(transcripts) { transcripts.isEmpty() }) delay(10) }
            assertTrue("Stop is offered while the transcript is saved", chat.canCancel)
            chat.stop()
            put.complete(Unit)
            withTimeout(5_000) { while (chat.rejectedSubmission == null) delay(10) }
            delay(100)
            assertEquals(emptyList<String>(), posts)
            assertTrue(chat.messages.isEmpty())
            assertTrue(!chat.isStreaming)
        } finally { chat.disposeForConsent() }
    }

    @Test fun theFirstTurnGoesOutInTheModeTheServerConfirms() = runBlocking {
        val chat = chat { PermissionMode.Auto }
        try {
            assertTrue(send(chat, "oi"))
            withTimeout(5_000) { while (posts.isEmpty()) delay(10) }
            assertTrue(posts[0], posts[0].contains("\"permissionMode\":\"auto\""))
            assertEquals(PermissionMode.Auto, chat.permissionMode)
        } finally { chat.disposeForConsent() }
    }

    @Test fun aModePickedInTheConversationIsSentWithoutAskingAgain() = runBlocking {
        var asked = false
        val chat = chat { asked = true; PermissionMode.Auto }
        try {
            chat.updatePermissionMode(PermissionMode.Bypass)
            assertTrue(send(chat, "oi"))
            withTimeout(5_000) { while (posts.isEmpty()) delay(10) }
            assertTrue(posts[0], posts[0].contains("\"permissionMode\":\"bypass\""))
            assertTrue(!asked)
        } finally { chat.disposeForConsent() }
    }
}
