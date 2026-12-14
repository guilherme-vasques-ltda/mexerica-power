package ai.nuphos.android.mexerica.vaultentries

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Desktop's vectors (apps/desktop/electron/mexerica/vault-entries/vectors.json), read where they live. */
class EntrySchemaTest {
    private val root = generateSequence(File(System.getProperty("user.dir")).absoluteFile) { it.parentFile }
        .first { File(it, "apps/desktop").isDirectory }
    private val vectors = Json.parseToJsonElement(File(root, "apps/desktop/electron/mexerica/vault-entries/vectors.json").readText()).jsonObject
    private val today = vectors.getValue("today").jsonPrimitive.content

    private fun entryJson(entry: EntrySchema.Entry) = Json.parseToJsonElement(EntrySchema.canonicalJson(entry))

    @Test fun `every vector checks the same as on Desktop`() {
        var count = 0
        for (vector in vectors.getValue("vectors").jsonArray) {
            val v = vector.jsonObject
            val name = v.getValue("name").jsonPrimitive.content
            val result = EntrySchema.check(v["input"], today)
            if (v.getValue("ok").jsonPrimitive.boolean) {
                assertTrue(name, result is EntrySchema.Checked.Ok)
                val entry = (result as EntrySchema.Checked.Ok).entry
                assertEquals(name, v.getValue("entry"), entryJson(entry))
                assertEquals(name, v.getValue("canonicalBytes").jsonPrimitive.int, EntrySchema.canonicalJson(entry).toByteArray().size)
            } else {
                val expected = (v.getValue("errors") as JsonArray).map {
                    val e = it.jsonObject
                    EntrySchema.Error(e.getValue("field").jsonPrimitive.content, e.getValue("code").jsonPrimitive.content)
                }
                assertEquals(name, EntrySchema.Checked.Refused(expected), result)
            }
            count++
        }
        assertTrue(count >= 60)
    }

    @Test fun `only the site, the login and the username are shown to a Bot`() {
        val shown = EntrySchema.FIELDS.flatMap { (type, fields) -> fields.filter { it.bot }.map { "$type.${it.id}" } }
        assertEquals(listOf("site.site", "site.login", "login.username"), shown)
    }

    @Test fun `a normalised entry checks to itself`() {
        for (vector in vectors.getValue("vectors").jsonArray) {
            val result = EntrySchema.check(vector.jsonObject["input"], today) as? EntrySchema.Checked.Ok ?: continue
            assertEquals(result, EntrySchema.check(entryJson(result.entry) as JsonObject, today))
        }
    }
}
