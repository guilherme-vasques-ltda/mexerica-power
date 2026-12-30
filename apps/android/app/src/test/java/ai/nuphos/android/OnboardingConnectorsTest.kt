// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android

import ai.nuphos.android.R
import ai.nuphos.android.model.CredentialCatalog
import ai.nuphos.android.model.OnboardingConnectors
import ai.nuphos.android.model.Words
import ai.nuphos.android.ui.chats.OnboardingConnectorItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The tour's tools and the first chat's buttons, from one table, as iOS `OnboardingConnectorsTests`. */
class OnboardingConnectorsTest {
    @Test fun theTourListsOnlyToolsThePhoneCanConnectInGroups() {
        val groups = OnboardingConnectors.tourGroups()
        assertEquals(listOf(R.string.onboarding_tools_personal, R.string.onboarding_tools_projects, R.string.onboarding_tools_docs,
            R.string.onboarding_tools_code, R.string.onboarding_tools_monitoring), groups.map { it.first })
        // Gmail, Google Drive and Google Calendar sign in to the member's own Google account (#5851), as iOS.
        assertEquals(listOf("gmail", "google-drive", "google-calendar", "linear", "jira", "asana", "trello", "plaud", "github", "sentry"),
            groups.flatMap { it.second }.map { it.key })
    }

    @Test fun onlyPicksThePhoneCanConnectGetAButtonInTableOrder() {
        val picks = listOf("sentry", "gmail", "slack", "github", "linear")
        assertEquals(listOf("gmail", "linear", "github", "sentry"), OnboardingConnectors.connectable(picks).map { it.key })
        // A connector the server cannot select drops out; the member's own account needs no team connect key.
        val withoutLinear = CredentialCatalog.CONNECT_KEYS - "linear"
        assertEquals(listOf("gmail", "github", "sentry"), OnboardingConnectors.connectable(picks, withoutLinear).map { it.key })
    }

    @Test fun googlePicksSayTheySignInWithTheMembersOwnAccount() {
        val gmail = OnboardingConnectors.connectable(listOf("gmail"))
        assertTrue(OnboardingConnectors.greeting(gmail).endsWith(
            "You picked: Gmail. Tap Connect below and we can try a small job with your trial credit, for example: sum up your recent mail.\n\n" +
                "Google tools sign in with your own Google account."))
        val mixed = OnboardingConnectors.connectable(listOf("linear", "google-calendar"))
        assertTrue(OnboardingConnectors.greeting(mixed).endsWith("Google tools sign in with your own Google account."))
        assertTrue(OnboardingConnectors.instructions(mixed).contains(
            "Google Calendar use their own Google account (a Personal Credential, not a team connector)."))
        // No Google pick, no Google note.
        val linear = OnboardingConnectors.connectable(listOf("linear"))
        assertFalse(OnboardingConnectors.greeting(linear).contains("Google"))
        assertFalse(OnboardingConnectors.instructions(linear).contains("Google"))
    }

    @Test fun googleButtonsSelectAPersonalCredentialAndTeamOnesTheirConnectKey() {
        val gmail = OnboardingConnectorItem.of("gmail")!!
        assertNull(gmail.connector)
        assertEquals("Gmail", gmail.title)
        assertEquals("personalCredentialIds", gmail.selectionKey)
        val linear = OnboardingConnectorItem.of("linear")!!
        assertEquals("linear", linear.connector?.key)
        assertEquals(CredentialCatalog.CONNECT_KEYS["linear"], linear.selectionKey)
        assertNull(OnboardingConnectorItem.of("not-a-tool"))
    }

    @Test fun everyLanguageHasItsOwnGreeting() {
        val values = File(System.getProperty("nuphos.strings")!!)
        val names = R.string::class.java.fields.associate { it.getInt(null) to it.name }
        val greeting = listOf("box", "trial", "ask", "picked", "google").map { "onboarding_greeting_$it" } +
            OnboardingConnectors.tools.map { names.getValue(it.task) }
        val english = File(values, "strings_onboarding.xml").readLines().filter { line -> greeting.any { "name=\"$it\"" in line } }
        assertEquals(greeting.size, english.size)
        val locales = values.parentFile!!.listFiles { dir -> dir.name.startsWith("values-") && File(dir, "strings_onboarding.xml").exists() }!!
        for (dir in locales) {
            val lines = File(dir, "strings_onboarding.xml").readLines()
            for (name in greeting) assertEquals("$name in ${dir.name}", 1, lines.count { "name=\"$name\"" in it })
            for (line in english) assertFalse("${dir.name}: $line", line in lines)
        }
    }

    @Test fun everyToolHasItsOwnTryPromptInEveryLanguage() {
        val values = File(System.getProperty("nuphos.strings")!!)
        val locales = values.parentFile!!.listFiles { dir -> dir.name.startsWith("values") && File(dir, "strings_onboarding.xml").exists() }!!
        assertEquals(22, locales.size)
        val names = R.string::class.java.fields.associate { it.getInt(null) to it.name }
        for (tool in OnboardingConnectors.tools) {
            assertTrue(tool.key, Words(tool.tryPrompt).startsWith("${tool.title} is connected. Please "))
            val name = names.getValue(tool.tryPrompt)
            for (dir in locales) assertTrue("$name in ${dir.name}", "name=\"$name\"" in File(dir, "strings_onboarding.xml").readText())
        }
        assertEquals(OnboardingConnectors.tools.size, OnboardingConnectors.tools.map { it.tryPrompt }.toSet().size)
    }
}
