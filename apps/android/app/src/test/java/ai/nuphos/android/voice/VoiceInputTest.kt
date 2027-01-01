// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.voice

import java.io.File
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.runCurrent
import org.junit.Assert.*
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class VoiceInputTest {
    private class Settings : VoiceSettings {
        override var prompt = DEFAULT_WHISPER_PROMPT
    }
    private class Take : VoiceTake {
        val file = File.createTempFile("voice-fixture", ".m4a").apply { writeText("synthetic audio") }
        var starts = 0
        var stops = 0
        var canceled = false
        override fun start() { starts++ }
        var limit = false
        override val full get() = limit
        override fun level() = .5f
        override fun stop(): File { stops++; return file }
        override fun cancel() { canceled = true; file.delete() }
    }
    private class Transport : WhisperTransport {
        var uploads = 0
        var result = CompletableDeferred<Transcript>()
        override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript { uploads++; return result.await() }
    }
    /** The same list as iOS's `Whisper.defaultPrompt`. */
    @Test fun defaultPromptListsTheNamesToSpell() =
        assertEquals("Mexerica, Claude Code, Codex, GitHub, Linear, Slack, Discord.", DEFAULT_WHISPER_PROMPT)

    @Test fun inboxRetryOnlyUpdatesTheOriginalFieldOnce() = runTest {
        val take = Take()
        val transport = Transport()
        val fields = mutableListOf("First", "Second")
        val target = ai.nuphos.android.mexerica.voice.AnswerTarget()
        target.select(1) { fields[1] = appendDictation(fields[1], it) }
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { true }), target::write)
        input.awaitingPermission()
        input.permissionResult(true)
        input.finish()
        transport.result.completeExceptionally(VoiceFailure(503))
        runCurrent()
        assertTrue(input.canRetryAudio)
        assertEquals(listOf("First", "Second"), fields)
        transport.result = CompletableDeferred()
        input.retryAudio()
        input.retryAudio()
        fields[0] = "Edited while waiting"
        transport.result.complete(Transcript("words", "english"))
        runCurrent()
        assertEquals(listOf("Edited while waiting", "Second words"), fields)
        assertEquals(2, transport.uploads)
        assertNull(target.index)
        assertFalse(take.file.exists())
    }

    @Test fun duplicateFinishUploadsOnceAndOnlyAppendsText() = runTest {
        val take = Take(); val transport = Transport(); var draft = "Existing"
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }, { "繁體" }), backgroundScope, VoiceAccess("fixture-token", "A", { true })) { draft = appendDictation(draft, it); true }
        input.awaitingPermission(); input.permissionResult(true); input.finish(); input.finish()
        runCurrent()
        assertEquals(1, transport.uploads); assertEquals(1, take.stops)
        transport.result.complete(Transcript("hello", "english"))
        // Conversion dispatcher is unnecessary for non-Chinese text.
        runCurrent()
        assertEquals("Existing hello", draft)
        assertEquals(VoiceInput.Phase.Idle, input.phase)
        input.cancel()
        assertFalse(take.file.exists())
    }
    @Test fun cancelDuringUploadNeverChangesDraftAndDeletesAudio() = runTest {
        val take = Take(); val transport = Transport(); var received = false
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope, VoiceAccess("fixture-token", "A", { true })) { received = true; true }
        input.awaitingPermission(); input.permissionResult(true); input.finish(); runCurrent()
        input.cancel(); transport.result.complete(Transcript("late reply", null)); runCurrent()
        assertFalse(received); assertFalse(take.file.exists()); assertEquals(VoiceInput.Phase.Idle, input.phase)
    }
    @Test fun canceledPermissionCannotStartMicrophone() = runTest {
        var starts = 0
        val input = VoiceInput(VoiceServices(Settings(), Transport(), { starts++; Take() }), backgroundScope, VoiceAccess("fixture-token", "A", { true })) { true }
        input.awaitingPermission(); input.cancel(); input.permissionResult(true)
        assertEquals(0, starts)
        input.awaitingPermission(); input.permissionResult(false)
        assertNotNull(input.error); assertEquals(VoiceInput.Phase.Idle, input.phase)
    }
    @Test fun subscriptionFailureKeepsDraftAndRemovesRecording() = runTest {
        val take = Take(); val transport = Transport(); var draft = "Existing"
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { true })) { draft = it; true }
        input.awaitingPermission(); input.permissionResult(true); input.finish(); runCurrent()
        transport.result.completeExceptionally(VoiceFailure(402)); runCurrent()
        assertEquals("Existing", draft); assertFalse(take.file.exists()); assertTrue(input.error!!.contains("subscription"))
    }
    @Test fun staleWorkspaceResultCannotWriteDraftOrExpireNewIdentity() = runTest {
        val take = Take(); val transport = Transport(); var current = true; var received = false; var expires = 0
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { current }, { expires++ })) { received = true; true }
        input.awaitingPermission(); input.permissionResult(true); input.finish(); runCurrent()
        current = false
        transport.result.completeExceptionally(VoiceFailure(401)); runCurrent()
        assertFalse(received); assertEquals(0, expires); assertFalse(take.file.exists())
    }
    @Test fun permissionResponseAfterWorkspaceChangeCannotStartRecorder() = runTest {
        var current = true; var starts = 0
        val input = VoiceInput(VoiceServices(Settings(), Transport(), { starts++; Take() }), backgroundScope,
            VoiceAccess("fixture-token", "A", { current })) { true }
        input.awaitingPermission(); current = false; input.permissionResult(true)
        assertEquals(0, starts); assertEquals(VoiceInput.Phase.Idle, input.phase)
    }
    /** Ten minutes of speech wait on the phone: nothing is sent until the person asks, and never to a scope that was left. */
    @Test fun theLongestTakeWaitsForThePersonToChoose() = runTest {
        for (choice in listOf("transcribe", "discard", "left before", "left after")) {
            val take = Take(); val transport = Transport(); var draft = "Existing"; var current = true
            val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
                VoiceAccess("fixture-token", "A", { current })) { draft = appendDictation(draft, it); true }
            input.awaitingPermission(); input.permissionResult(true); runCurrent()
            assertEquals(VoiceInput.Phase.Recording, input.phase)
            take.limit = true; current = choice != "left before"
            advanceTimeBy(600_000); runCurrent()
            assertEquals(VoiceInput.Phase.Idle, input.phase)
            assertEquals("nothing is sent unasked", 0, transport.uploads)
            assertEquals(current, take.file.exists()); assertEquals(current, input.reachedLimit); assertEquals(current, input.error != null)
            when (choice) {
                "discard" -> input.dismissError()
                "left after" -> { current = false; input.retryAudio() }
                "transcribe" -> {
                    input.retryAudio(); input.retryAudio(); runCurrent()
                    assertEquals(1, transport.uploads); assertEquals(1, take.stops)
                    transport.result.complete(Transcript("spoken words", "english"))
                }
            }
            runCurrent()
            assertEquals(choice, if (choice == "transcribe") 1 else 0, transport.uploads)
            assertEquals(if (choice == "transcribe") "Existing spoken words" else "Existing", draft)
            if (current) assertNull(input.error)
            assertFalse(input.canRetryAudio)
            assertEquals(VoiceInput.Phase.Idle, input.phase); assertFalse(take.file.exists())
        }
    }
    @Test fun theLongestTakeCanBeSentAgainWhenTheConnectionFails() = runTest {
        val take = Take(); val transport = Transport()
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { true })) { true }
        input.awaitingPermission(); input.permissionResult(true); runCurrent()
        take.limit = true; advanceTimeBy(61); runCurrent()
        input.retryAudio(); runCurrent()
        transport.result.completeExceptionally(VoiceFailure(0)); runCurrent()
        assertEquals(1, transport.uploads); assertTrue(input.canRetryAudio); assertFalse(input.reachedLimit)
        assertTrue(take.file.exists())
        input.cancel()
        assertFalse(take.file.exists())
    }
    @Test fun appendPreservesDraftWhitespaceAndIgnoresEmptyTranscription() {
        assertEquals("hello world", appendDictation("hello", " world "))
        assertEquals("hello\nworld", appendDictation("hello\n", "world"))
        assertEquals("hello ", appendDictation("hello ", "  "))
    }
    @Test fun explicitSendWritesTranscriptThenInvokesNormalSendOnceWhileIdle() = runTest {
        val take = Take(); val transport = Transport(); val events = mutableListOf<String>()
        lateinit var input: VoiceInput
        input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { true })) { events += "text:$it"; true }
        input.awaitingPermission(); input.permissionResult(true)
        input.finish { assertEquals(VoiceInput.Phase.Idle, input.phase); events += "send" }
        input.finish { fail("Duplicate finish cannot send") }; runCurrent()
        transport.result.complete(Transcript("spoken words", "english")); runCurrent()
        assertEquals(listOf("text:spoken words", "send"), events)
        assertEquals(1, transport.uploads); assertFalse(take.file.exists())
    }

    @Test fun lostSendAdmissionKeepsTranscriptWithoutCallingSend() = runTest {
        val take = Take(); val transport = Transport(); var allowed = true; var draft = "Existing"; var sends = 0
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { true })) { draft = appendDictation(draft, it); true }
        input.awaitingPermission(); input.permissionResult(true)
        input.finish { if (allowed) sends++ }; runCurrent(); allowed = false
        transport.result.complete(Transcript("spoken words", "english")); runCurrent()
        assertEquals("Existing spoken words", draft); assertEquals(0, sends)
        assertEquals(VoiceInput.Phase.Idle, input.phase)
    }

    @Test fun staleOwnerOrCancellationPreventsExplicitSend() = runTest {
        for (cancel in listOf(false, true)) {
            val take = Take(); val transport = Transport(); var current = true; var writes = 0; var sends = 0
            val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
                VoiceAccess("fixture-token", "A", { current })) { writes++; true }
            input.awaitingPermission(); input.permissionResult(true); input.finish { sends++ }; runCurrent()
            if (cancel) input.cancel() else current = false
            transport.result.complete(Transcript("late words", "english")); runCurrent()
            assertEquals(0, writes); assertEquals(0, sends); assertFalse(take.file.exists())
        }
    }

    @Test fun emptyTranscriptNeverSendsAnExistingDraft() = runTest {
        val take = Take(); val transport = Transport(); var draft = "Keep existing draft"; var sends = 0
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { true })) { draft = appendDictation(draft, it); true }
        input.awaitingPermission(); input.permissionResult(true); input.finish { sends++ }; runCurrent()
        transport.result.complete(Transcript("  ", "english")); runCurrent()
        assertEquals("Keep existing draft", draft); assertEquals(0, sends); assertNotNull(input.error)
    }

    @Test fun transcriptionFailureDoesNotInvokeExplicitSend() = runTest {
        val take = Take(); val transport = Transport(); var sends = 0
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { true })) { true }
        input.awaitingPermission(); input.permissionResult(true); input.finish { sends++ }; runCurrent()
        transport.result.completeExceptionally(VoiceFailure(503)); runCurrent()
        assertEquals(0, sends); assertNotNull(input.error)
        // Kept for the notice's Try again, and gone once the notice is closed.
        assertTrue(input.canRetryAudio); assertTrue(take.file.exists())
        input.dismissError()
        assertFalse(input.canRetryAudio); assertNull(input.error); assertFalse(take.file.exists())
    }

    @Test fun failedAudioIsSentAgainOnceAndOnlyJoinsTheDraft() = runTest {
        val take = Take(); val transport = Transport(); var draft = "Existing"; var sends = 0
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { true })) { draft = appendDictation(draft, it); true }
        input.awaitingPermission(); input.permissionResult(true); input.finish { sends++ }; runCurrent()
        transport.result.completeExceptionally(VoiceFailure(0)); runCurrent()
        // Still offline: the recording is there for one more try.
        transport.result = CompletableDeferred()
        input.retryAudio(); runCurrent()
        assertEquals(VoiceInput.Phase.Transcribing, input.phase); assertNull(input.error)
        transport.result.completeExceptionally(VoiceFailure(0)); runCurrent()
        assertTrue(input.canRetryAudio)
        transport.result = CompletableDeferred()
        input.retryAudio(); input.retryAudio(); runCurrent()
        assertEquals(3, transport.uploads); assertEquals(1, take.stops)
        transport.result.complete(Transcript("spoken words", "english")); runCurrent()
        assertEquals("Existing spoken words", draft); assertEquals(0, sends)
        assertEquals(VoiceInput.Phase.Idle, input.phase)
        assertFalse(input.canRetryAudio); assertFalse(take.file.exists())
    }

    @Test fun aFailureThatWouldRepeatIsNotOfferedAgain() = runTest {
        for (failure in listOf(VoiceFailure(401), VoiceFailure(402), VoiceFailure(413), VoiceFailure(503, "voice_unavailable"),
            ai.nuphos.android.mexerica.voice.VoiceToTextFailure("no key"), IllegalArgumentException("empty"))) {
            val take = Take(); val transport = Transport()
            val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
                VoiceAccess("fixture-token", "A", { true })) { true }
            input.awaitingPermission(); input.permissionResult(true); input.finish(); runCurrent()
            transport.result.completeExceptionally(failure); runCurrent()
            assertNotNull(input.error); assertFalse(failure.toString(), input.canRetryAudio); assertFalse(take.file.exists())
        }
    }

    @Test fun leavingTheChatOrTheAccountDeletesTheKeptAudio() = runTest {
        for (leaves in listOf(true, false)) {
            val take = Take(); val transport = Transport(); var current = true
            val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
                VoiceAccess("fixture-token", "A", { current })) { true }
            input.awaitingPermission(); input.permissionResult(true); input.finish(); runCurrent()
            transport.result.completeExceptionally(VoiceFailure(0)); runCurrent()
            assertTrue(take.file.exists())
            if (leaves) input.cancel() else { current = false; input.retryAudio(); runCurrent() }
            assertEquals(1, transport.uploads); assertFalse(input.canRetryAudio); assertFalse(take.file.exists())
        }
    }

    @Test fun aTeamOrAccountChangedDuringTheRetryNeverGetsTheWords() = runTest {
        val take = Take(); val transport = Transport(); var current = true; var received = false
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { current })) { received = true; true }
        input.awaitingPermission(); input.permissionResult(true); input.finish(); runCurrent()
        transport.result.completeExceptionally(VoiceFailure(0)); runCurrent()
        transport.result = CompletableDeferred()
        input.retryAudio(); runCurrent()
        assertEquals(2, transport.uploads)
        current = false
        transport.result.complete(Transcript("private late result", "english")); runCurrent()
        assertFalse(received); assertNull(input.pendingText); assertFalse(input.canRetryAudio); assertFalse(take.file.exists())
    }

    @Test fun onlyTheSameOwnerGetsARecordingBackAfterTheScreenIsDrawnAgain() = runTest {
        for (same in listOf(true, false)) {
            val take = Take(); val transport = Transport(); val redrawn = RedrawnDictation()
            fun input() = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
                VoiceAccess("fixture-token", "A", { true })) { true }
            val before = input()
            before.awaitingPermission(); before.permissionResult(true); before.finish(); runCurrent()
            transport.result.completeExceptionally(VoiceFailure(0)); runCurrent()
            val notice = before.error
            redrawn.keep("owner", before); before.cancel()
            assertTrue(take.file.exists())
            val after = input()
            redrawn.returnTo(if (same) "owner" else "someone else", after)
            assertEquals(same, after.canRetryAudio); assertEquals(same, take.file.exists())
            assertEquals(notice.takeIf { same }, after.error)
            after.cancel()
            assertFalse(take.file.exists())
        }
    }

    @Test fun launchDeletesOnlyRecordingsLeftBehind() {
        val directory = kotlin.io.path.createTempDirectory("voice-leftovers").toFile()
        val left = File(directory, "dictation-1.m4a").apply { writeText("audio") }
        val others = listOf("transfer-1", "my-dictation-1.m4a").map { File(directory, it).apply { writeText("file") } }
        val below = File(directory, "drafts").apply { mkdirs() }.let { File(it, "dictation-2.m4a") }.apply { writeText("file") }
        MicrophoneTake.deleteLeftovers(directory)
        assertFalse(left.exists()); assertTrue(others.all { it.exists() }); assertTrue(below.exists())
        directory.deleteRecursively()
    }

    @Test fun rejectedTranscriptApplicationNeverSendsOldDraftAndCanRecoverWithoutSending() = runTest {
        val take = Take(); val transport = Transport(); var applied = false; var sends = 0; var draft = "Old draft"
        val input = VoiceInput(VoiceServices(Settings(), transport, { take }), backgroundScope,
            VoiceAccess("fixture-token", "A", { true })) {
            if (applied) { draft = appendDictation(draft, it); true } else false
        }
        input.awaitingPermission(); input.permissionResult(true); input.finish { sends++ }; runCurrent()
        transport.result.complete(Transcript("recognized words", "english")); runCurrent()
        assertEquals("Old draft", draft); assertEquals(0, sends)
        assertEquals("recognized words", input.pendingText); assertNotNull(input.error)
        applied = true; input.retryText()
        assertEquals("Old draft recognized words", draft); assertEquals(0, sends)
        assertNull(input.pendingText)
    }

}
