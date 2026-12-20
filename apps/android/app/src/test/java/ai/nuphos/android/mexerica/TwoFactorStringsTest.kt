package ai.nuphos.android.mexerica

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The two-factor code screens speak every language the app ships, Portuguese included (MEP-1242). */
class TwoFactorStringsTest {
    private val values = File(System.getProperty("nuphos.strings")!!)
    private val keys = listOf(
        "shell_auth_mfa_invalid",
        "shell_auth_mfa_too_many",
        "shell_two_factor_recovery_body",
        "shell_step_up_title",
        "shell_step_up_body",
        "shell_step_up_continue",
    )

    private fun strings(dir: File): Map<String, String> =
        Regex("""<string name="([^"]+)">(.*?)</string>""").findAll(File(dir, "strings_shell.xml").readText())
            .associate { it.groupValues[1] to it.groupValues[2] }

    @Test fun everyLocaleHasTheTwoFactorCopy() {
        val locales = values.parentFile!!.listFiles { dir -> dir.name.startsWith("values-") }!!
            .filter { File(it, "strings_shell.xml").isFile }
        assertTrue(locales.map { it.name }.containsAll(listOf("values-pt", "values-pt-rBR")))
        val english = strings(values)
        for (dir in locales) {
            val texts = strings(dir)
            for (key in keys) {
                val text = texts[key]
                assertFalse("$key in ${dir.name}", text.isNullOrBlank())
                assertNotEquals("$key in ${dir.name} is still English", english[key], text)
            }
        }
    }

    @Test fun portugueseSaysWhatARecoveryCodeIs() {
        for (name in listOf("values-pt", "values-pt-rBR")) {
            val texts = strings(File(values.parentFile, name))
            assertEquals(
                "Digite um dos códigos de recuperação que você salvou ao ativar a autenticação em dois fatores.",
                texts["shell_two_factor_recovery_body"],
            )
            assertEquals("Esse código não é válido. Confira e tente de novo.", texts["shell_auth_mfa_invalid"])
        }
    }
}
