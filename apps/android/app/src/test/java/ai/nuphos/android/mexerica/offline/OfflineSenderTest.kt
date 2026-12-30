package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.data.AttachmentTransfers
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ComposerAttachment
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException
import java.net.UnknownHostException

/** MEP-725: what a message kept on this device does until the server takes it. */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class OfflineSenderTest {
    @get:Rule val folder = TemporaryFolder()
    private val outbox by lazy { OfflineOutbox(folder.root) }
    private val server = FakeServer()
    private var clock = 1_000L
    private val sender by lazy { OfflineSender(outbox, server, { clock }) }

    @Test fun aCrashBeforeRenameKeepsOnlyCommittedMessages() {
        keep(send("saved"))
        val next = File(outbox.files("origin|ana").parentFile, "state.next").apply { writeText("unfinished") }
        val loaded = OfflineOutbox(folder.root).read("origin|ana")
        assertEquals(listOf("saved"), loaded.sends.map { it.id })
        assertFalse(next.exists())
    }

    private class FakeServer : OfflinePorts {
        var account: OfflineAccount? = OfflineAccount("origin|ana", "token-ana")
        var online = true
        var support: OfflineSupport? = OfflineSupport(sendOnce = true, resumeUploads = true)
        val posts = mutableListOf<JsonValue>()
        val uploads = mutableListOf<AttachmentTransfers.Intent?>()
        var answer: suspend (JsonValue) -> SendAnswer = { SendAnswer(202) }
        var duringUpload: suspend ((AttachmentTransfers.Intent?) -> Unit) -> Unit = {}
        override fun account() = account
        override fun online() = online
        override suspend fun support(account: OfflineAccount, teamId: String) = support
        override suspend fun upload(account: OfflineAccount, send: KeptSend, allowed: () -> Boolean,
            opened: (AttachmentTransfers.Intent?) -> Unit, percent: (Int) -> Unit): AttachmentTransfers.Ready {
            uploads += send.transfer
            duringUpload(opened)
            return AttachmentTransfers.Ready("group", "read the files of group", JsonValue.obj("type" to JsonValue.Str("data-attachment")))
        }
        override suspend fun post(account: OfflineAccount, send: KeptSend, body: JsonValue): SendAnswer { posts += body; return answer(body) }
        val ids get() = posts.map { it["messages"]?.get(0)?.get("id")?.stringValue }
    }

    private fun send(id: String, chat: String = "chat", team: String = "team", since: Long = clock) = KeptSend(id, team, chat, "text $id",
        JsonValue.obj("id" to JsonValue.Str(chat), "teamId" to JsonValue.Str(team), "streamId" to JsonValue.Str(id),
            "messages" to JsonValue.arr(JsonValue.obj("id" to JsonValue.Str(id), "role" to JsonValue.Str("user"),
                "parts" to JsonValue.arr(JsonValue.obj("type" to JsonValue.Str("text"), "text" to JsonValue.Str("text $id")))))), since)

    private fun keep(vararg sends: KeptSend, account: String = "origin|ana") {
        outbox.update(account) { it.copy(team = it.team ?: "team", sends = it.sends + sends) }
    }
    private fun kept(account: String = "origin|ana") = outbox.read(account).sends

    private fun files(account: String = "origin|ana") = outbox.files(account).listFiles().orEmpty().toList()

    private fun withFile(id: String) = send(id).copy(files = outbox.copy("origin|ana",
        listOf(ComposerAttachment(name = "notes.txt", kind = ComposerAttachment.Kind.File("notes".toByteArray(), "text/plain")))))

    @Test fun theQueueAndItsFilesSurviveClosingTheApp() {
        keep(withFile("a"), send("b"))
        val reopened = OfflineOutbox(folder.root)
        assertEquals(listOf("a", "b"), reopened.read("origin|ana").sends.map { it.id })
        val attachment = reopened.attachments("origin|ana", reopened.read("origin|ana").sends.first()).single()
        assertEquals("notes.txt", attachment.name)
        assertEquals("notes", (attachment.kind as ComposerAttachment.Kind.RetainedFile).source.open().use { it.readBytes().decodeToString() })
    }

    @Test fun aCopyWithoutItsMessageIsSweptAndAnUnreadableRecordIsSetAside() {
        keep(withFile("a"))
        outbox.copy("origin|ana", listOf(ComposerAttachment(name = "lost", kind = ComposerAttachment.Kind.File(byteArrayOf(1), "text/plain"))))
        assertEquals(2, files().size)
        OfflineOutbox(folder.root).read("origin|ana")
        assertEquals(1, files().size)
        val record = folder.root.walkTopDown().single { it.name == "state.json" }
        record.writeText("{")
        assertTrue(OfflineOutbox(folder.root).read("origin|ana").sends.isEmpty())
        assertTrue(File(record.parentFile, "unreadable.json").isFile)
        assertEquals("its files stay beside it", 1, files().size)
    }

    @Test fun whenTheNetworkComesBackMessagesGoInOrderByThemselves() = runTest {
        server.online = false
        keep(send("a"), send("b"), send("c"))
        val running = launch { sender.run() }
        runCurrent()
        assertTrue(server.posts.isEmpty())
        server.online = true
        sender.wake()
        runCurrent()
        assertEquals(listOf("a", "b", "c"), server.ids)
        assertTrue(server.posts.all { it["sendOnce"]?.boolValue == true && it["baseIndex"] == null })
        assertTrue(kept().isEmpty())
        running.cancel()
    }

    @Test fun oneAtATimeInAConversationAndAnotherOneDoesNotWait() = runTest {
        val first = CompletableDeferred<Unit>()
        server.answer = { if (it["streamId"]?.stringValue == "a-turn") first.await(); SendAnswer(202) }
        keep(send("a"), send("b"), send("x", chat = "other"))
        val round = async { sender.drain() }
        runCurrent()
        assertEquals(setOf("a", "x"), server.ids.toSet())
        first.complete(Unit)
        round.await()
        assertEquals("b", server.ids.last())
    }

    @Test fun aLostAnswerSendsTheSameIdAgainAndTheMessageLeavesOnTheAcceptance() = runTest {
        server.answer = { if (server.posts.size == 1) throw IOException("reset") else SendAnswer(202) }
        keep(send("a"))
        val running = launch { sender.run() }
        runCurrent()
        assertEquals(KeptState.Unconfirmed, kept().single().state)
        advanceTimeBy(1_999); runCurrent()
        assertEquals(1, server.posts.size)
        advanceTimeBy(2); runCurrent()
        assertEquals(listOf("a", "a"), server.ids)
        assertTrue(kept().isEmpty())
        running.cancel()
    }

    @Test fun aServerThatWasNeverReachedLeavesTheMessageWaiting() = runBlocking {
        server.answer = { throw UnknownHostException() }
        keep(send("a"))
        assertTrue(sender.drain())
        assertEquals(KeptState.Waiting, kept().single().state)
    }

    @Test fun passingAnswersAreTriedAgainAndARefusalWaitsForItsPerson() = runBlocking {
        keep(send("a"), send("b"))
        for (answer in listOf(SendAnswer(503), SendAnswer(429), SendAnswer(401), SendAnswer(409, "send_in_progress"),
            SendAnswer(403, "legal_consent_required"))) {
            server.answer = { answer }
            assertTrue("$answer", sender.drain())
            assertEquals(KeptState.Unconfirmed, kept().first().state)
        }
        assertFalse("a message still waiting holds the ones after it", "b" in server.ids)
        server.answer = { if (it["streamId"]?.stringValue == "a-turn") SendAnswer(403, "forbidden") else SendAnswer(202) }
        assertFalse(sender.drain())
        assertEquals("the one after a refused message went", "b", server.ids.last())
        assertEquals(listOf("a" to KeptState.Failed), kept().map { it.id to it.state })
        val before = server.posts.size
        assertFalse("only its person sends it again", sender.drain())
        assertEquals(before, server.posts.size)
    }

    @Test fun aMessageOlderThanADayDoesNotHoldTheNextOnes() = runBlocking {
        keep(send("old"))
        clock += OfflineSender.TOO_OLD_MS
        keep(send("new"))
        assertFalse(sender.drain())
        assertEquals(listOf<String?>("new"), server.ids)
        assertEquals(listOf("old" to KeptState.Failed), kept().map { it.id to it.state })
    }

    @Test fun waitsGrowFromTwoSecondsToAMinute() {
        assertEquals(listOf(2_000L, 4_000L, 8_000L, 16_000L, 32_000L, 60_000L, 60_000L), (0..6).map(OfflineSender::waitMillis))
    }

    @Test fun aServerWithoutTheCapabilityGetsNothing() = runBlocking {
        server.support = OfflineSupport()
        keep(withFile("a"))
        outbox.update("origin|ana") { it.copy(support = OfflineSupport(sendOnce = true, resumeUploads = true)) }
        assertFalse(sender.drain())
        assertTrue(server.posts.isEmpty() && server.uploads.isEmpty())
        assertEquals("kept, to be cancelled or sent later", 1, kept().size)
        assertFalse(outbox.read("origin|ana").support.sendOnce)
    }

    @Test fun theCapabilityIsReadFromTheServersAnswer() {
        assertEquals(OfflineSupport(), OfflineSupport.decode("""{"queueFirst":true}"""))
        assertEquals(OfflineSupport(true, true), OfflineSupport.decode("""{"offlineSend":{"version":1,"resumeUploads":true}}"""))
        assertEquals(OfflineSupport(true, false), OfflineSupport.decode("""{"offlineSend":{"version":1}}"""))
        assertEquals(OfflineSupport(), OfflineSupport.decode("""{"offlineSend":{"resumeUploads":true}}"""))
    }

    @Test fun theUploadsPlaceIsSavedBeforeTheFilesGoAndUsedOnTheNextTry() = runBlocking {
        val intent = AttachmentTransfers.Intent("group", "upload", "pending", "2099-01-01T00:00:00Z", emptyList())
        keep(withFile("a"))
        server.duringUpload = { opened -> opened(intent); throw IOException("connection lost") }
        assertTrue(sender.drain())
        assertEquals(intent, OfflineOutbox(folder.root).read("origin|ana").sends.single().transfer)
        assertTrue(server.posts.isEmpty())
        server.duringUpload = {}
        assertFalse(sender.drain())
        assertEquals(listOf(null, intent), server.uploads)
        val parts = server.posts.single()["messages"]?.get(0)?.get("parts")?.arrayValue.orEmpty()
        assertEquals(listOf("text a", "read the files of group"), parts.map { it["text"]?.stringValue })
        assertTrue("the copy goes with the message", files().isEmpty())
    }

    @Test fun afterADayAMessageWaitsForItsPerson() = runBlocking {
        keep(send("a"))
        clock += OfflineSender.TOO_OLD_MS
        assertFalse(sender.drain())
        assertTrue(server.posts.isEmpty())
        assertEquals(KeptState.Failed, kept().single().state)
    }

    @Test fun onlyTheAccountAndTeamInUseSend() = runBlocking {
        keep(send("a"), send("other-team", team = "team-2", chat = "chat-2"))
        server.account = OfflineAccount("origin|bia", "token-bia")
        outbox.update("origin|bia") { it.copy(team = "team") }
        assertFalse(sender.drain())
        assertTrue(server.posts.isEmpty())
        server.account = OfflineAccount("origin|ana", "token-ana")
        sender.drain()
        assertEquals(listOf<String?>("a"), server.ids)
        assertEquals(listOf("other-team"), kept().map { it.id })
    }

    @Test fun switchingTeamDuringTheUploadStopsTheMessage() = runBlocking {
        keep(withFile("a"))
        server.duringUpload = { outbox.update("origin|ana") { it.copy(team = "team-2") } }
        assertFalse(sender.drain())
        assertTrue(server.posts.isEmpty())
        assertEquals(1, kept().size)
    }

    @Test fun signingOutErasesTheAccountsMessagesAndCopiesAndNoOneElses() {
        keep(withFile("a"))
        keep(send("b"), account = "origin|bia")
        outbox.erase("origin|ana")
        assertTrue(kept().isEmpty() && files().isEmpty())
        assertTrue(folder.root.walkTopDown().filter { it.isFile }.none { it.readText().contains("text a") })
        assertEquals(1, kept("origin|bia").size)
    }

    @Test fun aRefusedSessionsMessagesWaitThirtyDaysForItsNextSignIn() {
        keep(withFile("a"))
        keep(send("b"), account = "origin|bia")
        val day = OfflineOutbox.UNCLAIMED_MS / 30
        fun launch(days: Int, vararg signedIn: String) = OfflineOutbox(folder.root).run {
            eraseUnclaimed(signedIn.toList(), clock + days * day)
            listOf("origin|ana", "origin|bia").map { read(it).sends.size }
        }

        assertEquals(listOf(1, 1), launch(0, "origin|bia"))
        assertEquals(listOf(1, 1), launch(29, "origin|bia"))
        // Signed in again: the time starts over.
        assertEquals(listOf(1, 1), launch(29, "origin|ana", "origin|bia"))
        assertEquals(listOf(1, 1), launch(31, "origin|bia"))
        assertEquals(listOf(1, 1), launch(60, "origin|bia"))
        assertEquals(listOf(0, 1), launch(61, "origin|bia"))
        assertTrue(files().isEmpty())
    }

    @Test fun usingTheAccountStartsTheThirtyDaysOverWithoutOpeningTheAppAgain() {
        keep(send("a"))
        val day = OfflineOutbox.UNCLAIMED_MS / 30
        fun launch(days: Int): Int = OfflineOutbox(folder.root).run {
            eraseUnclaimed(emptyList(), clock + days * day)
            read("origin|ana").sends.size
        }

        assertEquals(1, launch(0))
        // Signed in on day 29, which writes only the team in use, and refused before the next launch.
        outbox.update("origin|ana") { it.copy(team = "team") }
        assertEquals(1, launch(31))
        assertEquals(1, launch(60))
        assertEquals(0, launch(61))
    }

    @Test fun cancelErasesTheMessageAndItsCopyAndTheNextOneGoes() = runBlocking {
        keep(withFile("a"), send("b"))
        server.duringUpload = { outbox.update("origin|ana") { it.without("a") } }
        assertFalse(sender.drain())
        assertEquals(listOf<String?>("b"), server.ids)
        assertTrue(files().isEmpty() && kept().isEmpty())
    }
}
