package ai.nuphos.android.mexerica.mail

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-1722: the same promises as Desktop's `draft-session.test.ts`. */
class MailDraftSessionTest {
    /** A server that keeps one draft, with each call recorded. */
    private class Fake : MailDraftApi {
        val calls = mutableListOf<String>()
        val bodies = mutableListOf<MailDraftInput>()
        var kept: MailDraft? = null
        var onSend: suspend () -> MailSendResult = { MailSendResult("sent") }
        var onForward: (() -> Unit)? = null
        var onUpdate: (() -> Unit)? = null
        var onDelete: (() -> Unit)? = null

        private fun store(body: MailDraftInput, revision: Int) = MailDraft(id = "draft-1", accountId = body.accountId, to = body.to, cc = body.cc, bcc = body.bcc,
            subject = body.subject, text = body.text, isReply = body.replyTo != null, attachments = kept?.attachments.orEmpty(), revision = revision, digest = "digest-$revision").also { kept = it }

        override suspend fun drafts(): List<MailDraft> { calls += "drafts"; return listOfNotNull(kept) }
        override suspend fun createDraft(body: MailDraftInput): MailDraft { calls += "create"; bodies += body; return store(body, 1) }
        override suspend fun forward(body: MailDraftInput): MailCreatedDraft { calls += "forward"; bodies += body; onForward?.invoke(); return MailCreatedDraft(store(body, 1), listOf("large.zip")) }
        override suspend fun updateDraft(id: String, revision: Int, body: MailDraftInput): MailDraft {
            calls += "update $revision"; bodies += body; onUpdate?.invoke(); return store(body, revision + 1)
        }
        override suspend fun deleteDraft(id: String) { calls += "delete"; onDelete?.invoke(); kept = null }
        override suspend fun attach(id: String, revision: Int, file: MailFile): MailDraft {
            calls += "attach $revision"
            return kept!!.let { it.copy(revision = revision + 1, digest = "digest-${revision + 1}", attachments = it.attachments + MailAttachment("f1", file.name)) }.also { kept = it }
        }
        override suspend fun detach(id: String, attachmentId: String, revision: Int): MailDraft { calls += "detach $revision"; return kept!!.copy(revision = revision + 1, attachments = emptyList()).also { kept = it } }
        override suspend fun reopen(id: String, revision: Int): MailDraft { calls += "reopen"; return kept!!.copy(state = "draft", revision = revision + 1).also { kept = it } }
        override suspend fun send(id: String, revision: Int, digest: String): MailSendResult { calls += "send $revision $digest"; return onSend() }
        val sends get() = calls.count { it.startsWith("send") }
    }

    private fun MailDraftSession.to(address: String = "bia@example.com") = edit { it.copy(to = address) }
    private suspend fun MailDraftSession.confirmed() = (review() as MailReview.Ready).draft
    private suspend fun codeOf(job: suspend () -> Unit) = try { job(); "ok" } catch (e: MailFailure) { e.code }

    @Test fun anEmptyComposerWritesNothing() = runTest {
        val fake = Fake()
        MailDraftSession(fake, "a1").save()
        assertEquals(emptyList<String>(), fake.calls)
    }

    @Test fun onlyTheVersionThePersonConfirmedIsSent() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        session.to()
        session.save()
        session.edit { it.copy(text = "typed after the last save") }
        val asked = session.confirmed()
        assertEquals("typed after the last save", asked.text)
        assertEquals(0, fake.sends)
        assertTrue(session.send(asked) is MailOutcome.Sent)
        assertEquals(listOf("create", "update 1", "send 2 digest-2"), fake.calls)
        assertTrue(session.snapshot.done)
        assertEquals(MailOutcome.Ignored, session.send(asked))
    }

    @Test fun anythingChangedAfterTheQuestionStopsTheSend() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        session.to()
        val asked = session.confirmed()
        session.edit { it.copy(bcc = "eve@example.com") }
        assertEquals("mail_draft_changed", codeOf { session.send(asked) })
        session.save()
        assertEquals("mail_draft_changed", codeOf { session.send(asked) })
        assertEquals(0, fake.sends)
    }

    @Test fun aWrongOrMissingAddressNeverReachesTheServer() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        assertEquals(MailReview.Empty, session.review())
        session.to("bia@example.com, not an address")
        assertEquals(MailReview.Invalid, session.review())
        session.to((1..101).joinToString { "p$it@example.com" })
        assertEquals(MailReview.TooMany, session.review())
        assertEquals(emptyList<String>(), fake.calls)
    }

    private fun forwarding(fake: Fake) = MailDraftSession(fake, "a1", prefill = MailDraftInput("a1", subject = "Fwd: One", text = "One", forward = "m1"))

    @Test fun aForwardedMessageIsSentOnlyAfterItsFilesAreInTheDraft() = runTest {
        val fake = Fake()
        val session = forwarding(fake)
        session.to()
        assertEquals(MailFiles.Waiting, session.snapshot.files)
        assertEquals(MailReview.Ignored, session.review())
        session.prepare()
        session.prepare()
        assertEquals(listOf("forward"), fake.calls)
        assertEquals("m1", fake.bodies.single().forward)
        assertEquals(null, session.snapshot.files)
        assertEquals(listOf("large.zip"), session.snapshot.leftOut)
        session.edit { it.copy(text = "Two") }
        assertTrue(session.send(session.confirmed()) is MailOutcome.Sent)
        assertEquals(listOf("forward", "update 1", "send 2 digest-2"), fake.calls)
        assertEquals(null, fake.bodies.last().forward)
    }

    @Test fun filesThatCouldNotBeCopiedHoldTheSendUntilAnotherTry() = runTest {
        val fake = Fake()
        val session = forwarding(fake)
        session.to()
        fake.onForward = { throw MailFailure("mail_unreachable", 502) }
        assertEquals("mail_unreachable", codeOf { session.prepare() })
        assertEquals(MailFiles.Failed, session.snapshot.files)
        assertEquals(MailReview.Ignored, session.review())
        fake.onForward = null
        session.prepare()
        assertTrue(session.send(session.confirmed()) is MailOutcome.Sent)
        assertEquals(1, fake.sends)
    }

    @Test fun twoTapsSendOnce() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        session.to()
        val asked = session.confirmed()
        listOf(async { session.send(asked) }, async { session.send(asked) }).awaitAll()
        assertEquals(1, fake.sends)
    }

    @Test fun aDraftChangedElsewhereIsShownAndNotSent() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        session.to()
        val asked = session.confirmed()
        fake.onSend = { fake.kept = asked.copy(subject = "From Desktop", revision = 7); throw MailFailure("mail_draft_changed", 409) }
        assertEquals("mail_draft_changed", codeOf { session.send(asked) })
        assertEquals("From Desktop", session.snapshot.fields.subject)
        assertFalse(session.snapshot.unconfirmed)
    }

    @Test fun aSaveRefusedForANewerVersionShowsThatVersion() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        session.edit { it.copy(subject = "First") }
        session.save()
        fake.onUpdate = { fake.kept = fake.kept!!.copy(subject = "From Desktop", revision = 4); throw MailFailure("mail_draft_changed", 409) }
        session.edit { it.copy(subject = "Second") }
        assertEquals("mail_draft_changed", codeOf { session.save() })
        assertEquals("From Desktop", session.snapshot.fields.subject)
        assertFalse(session.snapshot.dirty)
    }

    @Test fun aRefusalFromBeforeTheSendKeepsTheDraftReady() = runTest {
        val refusals = listOf(
            "mail_access_send", "mail_sign_in_again", "mail_gmail_reconnect", "mail_gmail_off",
            "mail_access_organize", "mail_outlook_unreachable", "mail_outlook_off",
        )
        for (code in refusals) {
            val fake = Fake()
            val session = MailDraftSession(fake, "a1")
            session.to()
            val asked = session.confirmed()
            fake.onSend = { throw MailFailure(code, 403) }
            assertEquals(code, codeOf { session.send(asked) })
            assertFalse(code, session.snapshot.unconfirmed)
            assertTrue(code, session.snapshot.draft!!.editable)
            fake.onSend = { MailSendResult("sent") }
            assertTrue(code, session.send(session.confirmed()) is MailOutcome.Sent)
        }
    }

    @Test fun noClearAnswerHoldsTheNextSend() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        session.to()
        val asked = session.confirmed()
        fake.onSend = { throw MailFailure(null) }
        assertEquals(MailOutcome.Unknown, session.send(asked))
        assertTrue(session.snapshot.unconfirmed)
        assertEquals(MailReview.Ignored, session.review())
        assertEquals(MailOutcome.Ignored, session.send(asked))
        assertEquals(1, fake.sends)
        session.acknowledge()
        assertTrue(session.review() is MailReview.Ready)
    }

    @Test fun anUncertainDraftIsLockedUntilReopened() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        session.to()
        val asked = session.confirmed()
        fake.onSend = { MailSendResult("uncertain", draft = asked.copy(state = "uncertain")) }
        assertEquals(MailOutcome.Uncertain, session.send(asked))
        session.edit { it.copy(subject = "ignored") }
        assertEquals("", session.snapshot.fields.subject)
        assertEquals(MailReview.Ignored, session.review())
        session.reopen()
        assertTrue(session.snapshot.draft!!.editable)
    }

    @Test fun aDeleteRefusedBecauseItIsGoingOutShowsIt() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        session.to()
        session.save()
        fake.onDelete = { fake.kept = fake.kept!!.copy(state = "sending"); throw MailFailure("mail_draft_changed", 409) }
        assertEquals("mail_draft_changed", codeOf { session.discard() })
        assertEquals("sending", session.snapshot.draft?.state)
        assertFalse(session.snapshot.done)
    }

    @Test fun aReplyKeepsWhatItAnswersAndADiscardStaysDiscarded() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1", prefill = MailDraftInput("a1", to = listOf(MailPerson("Bia", "bia@example.com")), subject = "Re: hi", replyTo = "m1"))
        assertTrue(session.isReply)
        session.save()
        assertEquals("an untouched reply is not saved", emptyList<String>(), fake.calls)
        session.edit { it.copy(text = "Sure") }
        session.save()
        assertEquals("m1", fake.bodies.single().replyTo)
        session.discard()
        session.edit { it.copy(text = "late") }
        session.save()
        assertEquals(listOf("create", "delete"), fake.calls)
    }

    @Test fun aFileGoesToADraftThatExistsAndCountsAsAChange() = runTest {
        val fake = Fake()
        val session = MailDraftSession(fake, "a1")
        session.attach(MailFile("plan.txt", "text/plain", ByteArray(3)))
        assertEquals(listOf("create", "attach 1"), fake.calls)
        session.to()
        val asked = session.confirmed()
        assertEquals(listOf("plan.txt"), asked.attachments.map { it.name })
        session.send(asked)
        assertEquals("send 3 digest-3", fake.calls.last())
    }
}
