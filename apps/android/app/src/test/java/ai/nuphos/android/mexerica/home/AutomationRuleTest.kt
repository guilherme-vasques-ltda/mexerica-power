package ai.nuphos.android.mexerica.home

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale
import javax.xml.parsers.DocumentBuilderFactory

class AutomationRuleTest {
    private val saoPaulo = ZoneId.of("America/Sao_Paulo")
    private val losAngeles = ZoneId.of("America/Los_Angeles")
    private val day = LocalDate.of(2026, 12, 11)

    private fun text(cron: String, locale: Locale, folder: String, device: ZoneId = saoPaulo, zone: String = "America/Sao_Paulo"): String? {
        val rule = AutomationRule.parse(cron, zone, device, day) ?: return null
        val s = AppStrings.read(folder)
        val words = AutomationRule.Words(
            s.getValue("mexerica_home_rule_daily"), s.getValue("mexerica_home_rule_weekdays"), s.getValue("mexerica_home_rule_on_days"),
            s.getValue("mexerica_home_rule_monthly"), s.getValue("mexerica_home_rule_every_hour"), s.getValue("mexerica_home_rule_every_hours"),
            s.getValue("mexerica_home_rule_join"), s.getValue("mexerica_home_rule_join_last"),
        )
        return AutomationRule.describe(rule, words, locale).replace('\u202F', ' ').replace('\u00A0', ' ')
    }

    private val en = Locale.US
    private val es = Locale.forLanguageTag("es-ES")
    private val pt = Locale.forLanguageTag("pt-BR")

    @Test fun everyDayInTheDeviceZone() {
        assertEquals("Every day at 6:00 AM", text("0 11 * * *", en, "values", device = losAngeles))
        assertEquals("Todos los días a las 11:00", text("0 11 * * *", es, "values-es"))
        assertEquals("Todos os dias às 11:00", text("0 11 * * *", pt, "values-pt-rBR"))
    }

    @Test fun weekdays() {
        assertEquals("Weekdays at 9:30 AM", text("30 9 * * 1-5", en, "values"))
        assertEquals("De lunes a viernes a las 9:30", text("30 9 * * MON-FRI", es, "values-es"))
        assertEquals("Dias úteis às 09:30", text("30 9 * * 1-5", pt, "values-pt-rBR"))
    }

    @Test fun chosenDays() {
        assertEquals("Monday, Wednesday and Friday at 1:00 PM", text("0 13 * * 1,3,5", en, "values"))
        assertEquals("Lunes, miércoles y viernes a las 13:00", text("0 13 * * 1,3,5", es, "values-es"))
        assertEquals("Segunda-feira, quarta-feira e sexta-feira às 13:00", text("0 13 * * 1,3,5", pt, "values-pt-rBR"))
        assertEquals("Domingo às 10:00", text("0 10 * * 0", pt, "values-pt-rBR"))
    }

    @Test fun daysMoveWhenTheDeviceZoneCrossesMidnight() {
        assertEquals("Sunday at 8:00 PM", text("0 1 * * 1", en, "values", device = losAngeles))
        assertEquals("Domingo a las 20:00", text("0 1 * * 1", es, "values-es", device = losAngeles))
    }

    @Test fun dayOfTheMonth() {
        assertEquals("Day 28 of every month at 8:00 PM", text("0 20 28 * *", en, "values"))
        assertEquals("El día 28 de cada mes a las 20:00", text("0 20 28 * *", es, "values-es"))
        assertEquals("Dia 28 de cada mês às 20:00", text("0 20 28 * *", pt, "values-pt-rBR"))
        assertNull(text("0 1 28 * *", en, "values", device = losAngeles))
    }

    @Test fun everyFewHours() {
        assertEquals("Every 6 hours", text("0 */6 * * *", en, "values"))
        assertEquals("Cada 6 horas", text("0 */6 * * *", es, "values-es"))
        assertEquals("A cada 6 horas", text("0 */6 * * *", pt, "values-pt-rBR"))
        assertEquals("Every hour", text("15 * * * *", en, "values"))
        assertEquals("A cada hora", text("15 * * * *", pt, "values-pt-rBR"))
    }

    @Test fun unusualCronFallsBackToTheServer() {
        assertNull(AutomationRule.parse("*/15 * * * *", "America/Sao_Paulo", saoPaulo, day))
        assertNull(AutomationRule.parse("0 9 * 1 *", "America/Sao_Paulo", saoPaulo, day))
        assertNull(AutomationRule.parse("0 9 1 * 1", "America/Sao_Paulo", saoPaulo, day))
        assertNull(AutomationRule.parse("0 9 * * *", null, saoPaulo, day))
        assertNull(AutomationRule.parse("0 9 * * *", "Not/AZone", saoPaulo, day))
        assertNull(AutomationRule.parse("@daily", "America/Sao_Paulo", saoPaulo, day))
    }

    @Test fun everyLanguageHasTheRuleWords() {
        val keys = AppStrings.read("values").keys.filter { it.startsWith("mexerica_home_") }
        File(AppStrings.RES).listFiles { f -> f.name.startsWith("values-") && File(f, "strings_mexerica_home.xml").exists() }!!.forEach { folder ->
            val missing = keys - AppStrings.read(folder.name).keys
            assertEquals("${folder.name} is missing $missing", emptySet<String>(), missing.toSet())
        }
    }
}

/** The app's real strings_mexerica_home.xml for one values folder, so tests check the words people see. */
object AppStrings {
    const val RES = "src/main/res"

    fun read(folder: String): Map<String, String> {
        val doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File("$RES/$folder/strings_mexerica_home.xml"))
        val nodes = doc.getElementsByTagName("string")
        return (0 until nodes.length).associate { i ->
            val node = nodes.item(i)
            node.attributes.getNamedItem("name").nodeValue to node.textContent.replace("\\'", "'").replace("\\\"", "\"")
        }
    }
}
