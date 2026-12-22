package ai.nuphos.android.mexerica

import ai.nuphos.android.data.OnboardingLanguage
import java.io.File
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The welcome screen switches between languages offline, so each install must carry all of them (MEP-1723). */
class LanguagePackagingTest {
    private val values = File(System.getProperty("nuphos.strings")!!)

    @Test fun storeBundleKeepsEveryLanguageInTheBaseApk() {
        val build = File(values, "../../../../build.gradle.kts").canonicalFile.readText()
        assertTrue(Regex("""bundle\s*\{\s*language\s*\{\s*enableSplit\s*=\s*false\s*\}""").containsMatchIn(build))
    }

    @Test fun everyWelcomeLanguageHasItsOwnStrings() {
        val shipped = values.parentFile!!.listFiles { dir -> dir.name.startsWith("values-") }!!
            .filter { dir -> dir.listFiles()!!.any { it.name.startsWith("strings_") } }
            .map { it.name.removePrefix("values-") }
            .map { if (it.startsWith("b+")) it.removePrefix("b+").replace('+', '-') else it.replace("-r", "-") }
            .map { OnboardingLanguage.code(Locale.forLanguageTag(it)) }
            .toSet() + "en"
        assertEquals(OnboardingLanguage.codes.toSet(), shipped)
    }
}
