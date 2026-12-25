package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.data.JsonValue
import java.io.File
import java.time.LocalDate
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-1722: the E-mail rules that need no screen, with made-up people. */
class MailRulesTest {
    private val bia = MailPerson("Bia", "bia@example.com")

    private fun summary(account: String, id: String, date: String) = MailSummary(id = id, accountId = account, date = date)

    private fun message(from: MailPerson = bia, replyTo: List<MailPerson> = emptyList(), subject: String = "Plan", text: String = "One\n\nTwo\n") =
        MailMessage(id = "m1", accountId = "a1", from = listOf(from), to = listOf(MailPerson("Caio", "caio@example.com")), replyTo = replyTo,
            subject = subject, text = text)

    @Test fun recipientsAreReadAsTyped() {
        val typed = MailRules.parseRecipients("ana@example.com; \"Souza, Bia\" <bia@example.com>,\nCaio <caio@example.com>, ")
        assertFalse(typed.invalid)
        assertEquals(listOf(MailPerson("", "ana@example.com"), MailPerson("Souza, Bia", "bia@example.com"), MailPerson("Caio", "caio@example.com")), typed.people)
        assertTrue(MailRules.parseRecipients("ana@example.com, not an address").invalid)
        assertEquals(typed.people, MailRules.parseRecipients(MailRules.formatRecipients(typed.people)).people)
    }

    @Test fun aNameCannotSmuggleAnotherRecipient() {
        val shown = MailRules.formatRecipients(listOf(MailPerson("Bia\" <eve@example.com>,\n", "bia@example.com")))
        assertEquals(listOf("bia@example.com"), MailRules.parseRecipients(shown).people.map { it.address })
    }

    @Test fun addressesAndServersFollowTheServersShapes() {
        listOf("a@example.com", "a.b+c@mail.example.com").forEach { assertTrue(it, MailRules.isAddress(it)) }
        listOf("a", "a@b", ".a@example.com", "a..b@example.com", "a@example.com\n").forEach { assertFalse(it, MailRules.isAddress(it)) }
        assertTrue(MailRules.isHost("imap.example.com"))
        listOf("localhost", "127.0.0.1", "https://imap.example.com", "imap.example.com:993").forEach { assertFalse(it, MailRules.isHost(it)) }
    }

    @Test fun aReplyGoesToWhoWroteAndQuotes() {
        val reply = MailRules.reply(message(), "On Monday, Bia wrote:", "ana@example.com")
        assertEquals(listOf(bia), reply.to)
        assertEquals("Re: Plan", reply.subject)
        assertEquals("\n\nOn Monday, Bia wrote:\n> One\n>\n> Two", reply.text)
        assertEquals("m1", reply.replyTo)
        assertEquals("RE: Plan", MailRules.reply(message(subject = "RE: Plan"), "", "").subject)
        assertEquals("list@example.com", MailRules.reply(message(replyTo = listOf(MailPerson("", "list@example.com"))), "", "").to.single().address)
        assertEquals("caio@example.com", MailRules.reply(message(from = MailPerson("Ana", "Ana@example.com")), "", "ana@example.com").to.single().address)
    }

    @Test fun anAnswerToEveryoneFollowsTheCasesOfEveryApp() {
        val cases = JsonValue.parse(File("../../desktop/shared/mexerica/mail-reply-all-cases.json").readText())!!.arrayValue!!
        assertTrue(cases.size >= 8)
        cases.forEach { case ->
            fun list(value: JsonValue?, key: String) = value!![key]!!.arrayValue!!.map { it.stringValue!! }
            fun people(key: String) = list(case, key).map { MailPerson(address = it) }
            val everyone = MailRules.everyone(message().copy(from = people("from"), replyTo = people("replyTo"), to = people("to"), cc = people("cc")), list(case, "own"))
            val expected = case["expect"]
            assertEquals(case["name"]!!.stringValue, listOf(list(expected, "to"), list(expected, "cc"), expected!!["hiddenCopy"]!!.boolValue),
                listOf(everyone.to.map { it.address }, everyone.cc.map { it.address }, everyone.hiddenCopy))
        }
    }

    @Test fun nestedLabelsFollowTheCasesOfEveryApp() {
        val cases = JsonValue.parse(File("../../desktop/shared/mexerica/mail-folder-tree-cases.json").readText())!!.arrayValue!!
        assertTrue(cases.size >= 5)
        fun rows(nodes: List<FolderNode>, depth: Int): List<Triple<Int, String, String?>> =
            nodes.flatMap { listOf(Triple(depth, it.label, it.folder?.path)) + rows(it.children, depth + 1) }
        cases.forEach { case ->
            val folders = case["folders"]!!.arrayValue!!.map { MailFolder(path = it.stringValue!!, name = it.stringValue!!) }
            val expected = case["tree"]!!.arrayValue!!.map { Triple(it[0]!!.numberValue!!.toInt(), it[1]!!.stringValue!!, it[2]!!.stringValue) }
            assertEquals(case["name"]!!.stringValue, expected, rows(MailFolderTree.of(folders, case["nested"]!!.boolValue!!, Locale.ENGLISH), 0))
        }
    }

    @Test fun theShortListIsInboxSentAndSpam() {
        val roles = listOf("trash", "junk", "archive", "drafts", "sent", "inbox", "other")
        val folders = MailRules.ordered(roles.map { MailFolder(path = it, name = it, role = it) })
        assertEquals(listOf("inbox", "sent", "junk"), folders.filter(MailFolderTree::inCompactList).map { it.role })
    }

    @Test fun aForwardedMessageStartsWithNobody() {
        val draft = MailRules.forward(message(text = "Hello\n"), "Heading")
        assertEquals(emptyList<MailPerson>(), draft.to + draft.cc + draft.bcc)
        assertEquals("Fwd: Plan", draft.subject)
        assertEquals("\n\nHeading\n\nHello", draft.text)
        assertEquals("m1", draft.forward)
        assertEquals("Enc: Plan", MailRules.forward(message(subject = "Enc: Plan"), "").subject)
    }

    @Test fun aSearchDayIsWrittenTheSameInEveryLanguage() =
        assertEquals("2026/12/01", MailRules.searchDay(21, LocalDate.of(2026, 12, 22)))

    @Test fun theMergedListNeverPutsAnOlderPageAboveWhatWasShown() {
        val loaded = mapOf(
            "a" to listOf(summary("a", "1", "2026-12-20T10:00:00Z"), summary("a", "2", "2026-12-18T10:00:00Z")),
            "b" to listOf(summary("b", "1", "2026-12-19T10:00:00Z"), summary("b", "2", "2026-12-01T10:00:00Z")))
        assertEquals(listOf("a1", "b1", "a2"), MailRules.merge(loaded, mapOf("a" to "more", "b" to null)).map { it.accountId + it.id })
        assertEquals(4, MailRules.merge(loaded, mapOf("a" to null, "b" to null)).size)
    }

    @Test fun filesAreRefusedBeforeTheUpload() {
        val mega = 1024L * 1024
        assertNull(MailRules.fileProblem(emptyList(), listOf(8 * mega)))
        assertEquals(MailRules.FileProblem.TooLarge, MailRules.fileProblem(emptyList(), listOf(8 * mega + 1)))
        assertEquals(MailRules.FileProblem.TooLargeTogether, MailRules.fileProblem(listOf(MailAttachment("f", "f", bytes = 8 * mega)), listOf(8 * mega, 8 * mega)))
        assertEquals(MailRules.FileProblem.TooMany, MailRules.fileProblem(emptyList(), List(21) { 1L }))
        val long = MailRules.fileName("a".repeat(300) + ".pdf")
        assertEquals(200, long.length)
        assertTrue(long.endsWith(".pdf"))
    }

    @Test fun thePasswordIsNotInWhatGetsLogged() {
        val end = MailEndpoint("mail.example.com", 993, "tls")
        assertFalse(MailConnect("a@example.com", "", null, "not-a-real-one", end, end).toString().contains("not-a-real-one"))
    }
}
