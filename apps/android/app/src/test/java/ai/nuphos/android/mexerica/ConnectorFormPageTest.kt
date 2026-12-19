package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.model.ConnectorCatalog
import ai.nuphos.android.model.ConnectorFieldKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** What the page that connects a team service by its keys says about each service. */
class ConnectorFormPageTest {
    private val res = File("src/main/res")
    private val forms = ConnectorCatalog.all.filter { it.fields.isNotEmpty() }

    @Test fun everyServiceWithFieldsSaysWhatItLetsTheBotsDo() {
        assertTrue(forms.size >= 15)
        forms.forEach { assertNotNull(it.key, ConnectorGuides.summary(it.key)) }
        assertNull(ConnectorGuides.summary("github"))
    }

    @Test fun servicesWithOnlyOptionalKeysSayWhichTheyNeed() {
        assertEquals(R.string.mexerica_connector_either_betterstack, ConnectorGuides.either("betterstack"))
        assertEquals(R.string.mexerica_connector_either_uptime_kuma, ConnectorGuides.either("uptimeKuma"))
        assertNull(ConnectorGuides.either("notion"))
    }

    @Test fun guideLinksOpenTheServicesOwnPageOverHttps() {
        forms.mapNotNull { ConnectorGuides.url(it.key) }.forEach { assertTrue(it, it.startsWith("https://")) }
        assertNull(ConnectorGuides.url("zeabur"))
    }

    @Test fun nameAndAddressFieldsHaveHelp() {
        forms.flatMap { it.fields }.forEach { field ->
            val help = ConnectorGuides.help(field)
            when {
                field.key == "label" || field.key == "name" -> assertEquals(R.string.mexerica_connector_help_label, help)
                field.kind == ConnectorFieldKind.Url -> assertEquals(R.string.mexerica_connector_help_url, help)
                else -> assertNull(field.key, help)
            }
        }
    }

    @Test fun everyLanguageHasEveryStringAndNoInternalWord() {
        val names = Regex("name=\"([a-z0-9_]+)\">(.*)</string>")
        fun strings(dir: File) = names.findAll(File(dir, "strings_mexerica_connector_form.xml").readText()).associate { it.groupValues[1] to it.groupValues[2] }
        val base = strings(File(res, "values"))
        val dirs = res.listFiles()!!.filter { it.name.startsWith("values-") && File(it, "strings_mexerica_connector_form.xml").exists() }
        assertEquals(10, dirs.size)
        val internal = Regex("nuphos|engine|runtime|harness|composio|mcp__|token", RegexOption.IGNORE_CASE)
        (dirs + File(res, "values")).forEach { dir ->
            val translated = strings(dir)
            assertEquals(dir.name, base.keys, translated.keys)
            assertTrue(dir.name, translated["mexerica_connector_help_url"]!!.contains("%1\$s"))
            translated.forEach { (key, text) -> assertFalse("${dir.name} $key", internal.containsMatchIn(text)) }
        }
        assertEquals("Como conseguir a chave", strings(File(res, "values-pt-rBR"))["mexerica_connector_get_key"])
    }
}
