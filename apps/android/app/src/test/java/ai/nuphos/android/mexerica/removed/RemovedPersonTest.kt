package ai.nuphos.android.mexerica.removed

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.SessionAccess
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.ChannelPost
import ai.nuphos.android.model.ChannelPostPreview
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.MessageAttribution
import ai.nuphos.android.model.NuphosUser
import kotlinx.serialization.decodeFromString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** A removed person (MEP-1272): the app's label and no photo; without the flag, as with an older server, nothing changes. */
class RemovedPersonTest {
    private val base = ai.nuphos.android.BuildConfig.API_BASE_URL
    private val photo = "https://lh3.googleusercontent.com/photo"

    private fun meta(sender: String, source: String = "nuphos") =
        JsonValue.parse("""{"version":1,"source":"$source","sentAt":"2026-12-19T00:00:00Z","sender":$sender}""")

    @Test fun aRemovedSenderShowsTheLabelAndNoPhoto() {
        val gone = MessageAttribution.parse(meta("""{"type":"user","id":"u1","displayName":"Removed person","removed":true,"avatarURL":"$photo"}"""))!!
        assertTrue(gone.removed)
        assertEquals(RemovedPerson.label, gone.label)
        assertNull(gone.avatarURL)
    }

    @Test fun aSenderWithoutTheFlagIsUnchanged() {
        val ada = MessageAttribution.parse(meta("""{"type":"user","id":"u2","displayName":"Ada","avatarURL":"$photo"}"""))!!
        assertFalse(ada.removed)
        assertEquals("Ada", ada.label)
        assertEquals(photo, ada.avatarURL)
        for (flag in listOf("false", "\"true\"", "1")) {
            val other = MessageAttribution.parse(meta("""{"type":"user","id":"u2","displayName":"Ada","removed":$flag}"""))!!
            assertFalse(flag, other.removed)
            assertEquals(flag, "Ada", other.label)
        }
    }

    @Test fun anAgentTokenNamesTheRemovedPersonByTheLabel() {
        val via = MessageAttribution.parse(meta("""{"type":"agent","id":"bot","displayName":"Grok Bot","onBehalfOf":{"id":"u1","displayName":"Removed person","removed":true}}"""))!!
        assertEquals("Grok Bot · via ${RemovedPerson.label}", via.label)
        assertFalse(via.removed)
    }

    @Test fun aChannelWakesRemovedPosterShowsTheLabel() {
        val post = ChannelPostPreview.parse(JsonValue.parse(
            """{"id":"p1","text":"hi","more":0,"sender":{"type":"user","id":"u1","displayName":"Removed person","removed":true,"avatarURL":"$photo"}}"""))!!
        assertTrue(post.removed)
        assertEquals(RemovedPerson.label, post.name)
        assertNull(post.avatarURL)
    }

    @Test fun aChatPostByARemovedPersonShowsTheLabel() {
        val message: ChatMessage = Http.json.decodeFromString(
            """{"id":"m1","role":"user","metadata":{"version":1,"sender":{"type":"user","id":"u1","displayName":"Removed person","removed":true,"avatarURL":"$photo"},"sentAt":"2026-12-19T09:20:00.000Z"},"parts":[{"type":"text","text":"Morning!"}]}""")
        val post = ChannelPost.from(message)!!
        assertTrue(post.removed)
        assertEquals(RemovedPerson.label, post.name)
        assertNull(post.avatarURL)
        val kept = ChannelPost.from(Http.json.decodeFromString<ChatMessage>(
            """{"id":"m2","role":"user","metadata":{"version":1,"sender":{"type":"user","id":"u2","displayName":"Diana Prince"},"sentAt":"2026-12-19T09:20:00.000Z"},"parts":[{"type":"text","text":"Hi"}]}"""))!!
        assertFalse(kept.removed)
        assertEquals("Diana Prince", kept.name)
    }

    @Test fun aRemovedOwnerAndParticipantShowTheLabelAndNoPhoto() {
        val owner = Http.json.decodeFromString<AgentConversation.Owner>("""{"id":"u1","name":"Removed person","email":"","avatarURL":"","removed":true}""")
        assertEquals(RemovedPerson.label, owner.displayName)
        assertEquals("Ada", Http.json.decodeFromString<AgentConversation.Owner>("""{"id":"u2","name":"Ada"}""").displayName)

        val access = Http.json.decodeFromString<SessionAccess>(
            """{"generalAccess":"none","participants":[{"id":"u1","name":"Removed person","email":"","isOwner":true,"avatarURL":"","removed":true},{"id":"u2","name":"Ada","email":"ada@example.com","isOwner":false}]}""")
        val (gone, ada) = access.participants
        assertTrue(gone.removed)
        assertEquals(RemovedPerson.label, gone.displayName)
        assertFalse(ada.removed)
        assertEquals("Ada", ada.displayName)

        val user = NuphosUser("u1", name = "Removed person", avatarURL = photo, removed = true)
        assertEquals(RemovedPerson.label, user.displayName)
        assertNull(user.avatar)
        assertNotNull(NuphosUser("u2", name = "Ada", avatarURL = photo).avatar)
    }

    @Test fun theLabelIsTranslatedInEveryLanguage() {
        val res = File(System.getProperty("nuphos.strings")!!).parentFile
        val expected = mapOf("values" to "Removed person", "values-es" to "Persona eliminada", "values-fr" to "Personne supprimée",
            "values-in" to "Orang yang dihapus", "values-ja" to "削除されたユーザー", "values-ko" to "삭제된 사용자", "values-pt" to "Pessoa removida",
            "values-pt-rBR" to "Pessoa removida", "values-th" to "บุคคลที่ถูกลบ", "values-zh-rCN" to "已删除的用户", "values-zh-rTW" to "已刪除的使用者")
        for ((dir, value) in expected) {
            val text = res.resolve("$dir/strings_mexerica_removed_person.xml").readText()
            assertTrue(dir, text.contains("""<string name="mexerica_removed_person">$value</string>"""))
        }
        assertEquals("Removed person", RemovedPerson.label)
    }
}
