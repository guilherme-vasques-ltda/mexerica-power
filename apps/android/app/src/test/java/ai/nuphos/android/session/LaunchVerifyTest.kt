// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import ai.nuphos.android.R
import ai.nuphos.android.data.AccountApi
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.SavedAccount
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.mexerica.legal.LegalConsentRefresh
import ai.nuphos.android.model.NuphosUser
import android.app.Application
import android.os.Looper
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * A launch with a saved account asks for the user and both consents together, and tells the
 * consents only after the user. Every request waits here until its test answers it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class)
class LaunchVerifyTest {
    private class Asked(val path: String) { val answer = CompletableFuture<Pair<Int, String>>() }

    private val app: Application = RuntimeEnvironment.getApplication()
    private val token = "synthetic-launch-token-${System.nanoTime()}"
    private val ada = NuphosUser("synthetic-ada", "ada@example.invalid", "Ada", "ada")
    private val asked = CopyOnWriteArrayList<Asked>()
    private val clientBefore = Http.client
    private lateinit var tokens: TokenStore
    private lateinit var consent: LaunchConsent
    private lateinit var auth: AuthSession

    /** What Root shows as Home. */
    private val home get() = auth.state is AuthSession.State.SignedIn && auth.legalConsentError == null &&
        auth.legalConsentLoaded && auth.legalConsentAccepted && auth.aiAllowed

    @Before fun setUp() {
        AiAccess.clear()
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val call = Asked(chain.request().url.encodedPath).also { asked += it }
            val (code, body) = call.answer.get(30, TimeUnit.SECONDS)
            if (code == OFFLINE) throw IOException("Synthetic offline")
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(code).message("launch fixture").body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        tokens = TokenStore(app)
        tokens.write(token)
        // Without the encrypted store, which the JVM has not, only the current account is kept: this one.
        tokens.accounts = listOf(SavedAccount(BackendOrigin.current, ada, token))
        consent = LaunchConsent.preferences(app)
        consent.remember(token, ada.id, AccountApi.AI_CONSENT_VERSION)
        auth = AuthSession(app, tokens)
    }

    @After fun tearDown() {
        asked.forEach { it.answer.complete(OFFLINE to "") }
        settle()
        Http.client = clientBefore
        AiAccess.clear()
        LaunchTerms.preferences(app).clear()
        LaunchLists.preferences(app).forget(token)
    }

    private fun until(what: String, ok: () -> Boolean) {
        val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
        while (!ok()) {
            shadowOf(Looper.getMainLooper()).idle()
            if (ok()) return
            if (System.nanoTime() > end) fail("$what; asked: ${asked.map { it.path }}")
            Thread.sleep(1)
        }
    }

    /** Lets what was answered so far arrive, for checks that nothing changed. */
    private fun settle() = repeat(50) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(2) }

    private fun launch() {
        auth.restore()
        until("signed in from this device") { auth.state is AuthSession.State.SignedIn }
    }

    private fun count(path: String) = asked.count { it.path == path }

    /** Answers the request number [nth] for [path], once it is there. */
    private fun answer(path: String, code: Int, body: String = "{}", nth: Int = 1) {
        until("request $nth for $path") { count(path) >= nth }
        asked.filter { it.path == path }[nth - 1].answer.complete(code to body)
    }

    private fun user(id: String = ada.id) = """{"id":"$id","name":"Ada","username":"ada","email":"ada@example.invalid","avatarURL":""}"""
    private fun ai(accepted: Boolean) = """{"version":"${AccountApi.AI_CONSENT_VERSION}","accepted":$accepted}"""
    private fun legal(accepted: Boolean) = """{"version":"v","terms":{"requiredVersion":"v","accepted":$accepted},
        "privacy":{"requiredVersion":"v","accepted":$accepted},"allAccepted":$accepted}"""

    private fun assertNothingToldYet() {
        settle()
        assertEquals(AuthSession.State.SignedIn(ada), auth.state)
        assertFalse(auth.legalConsentLoaded)
        assertNull(auth.legalConsentError)
        assertNull(auth.consentError)
        assertFalse(auth.consentBusy)
        assertFalse(auth.legalConsentBusy)
        assertFalse(home)
    }

    @Test fun asksForTheUserAndBothConsentsTogether() {
        launch()
        until("three requests before the first answer") { asked.size == 3 }
        assertEquals(setOf(ME, AI, LEGAL), asked.map { it.path }.toSet())
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(true))
        assertNothingToldYet()
        answer(ME, 200, user())
        until("Home") { home }
        settle()
        assertEquals("nothing is asked twice", 3, asked.size)
        assertFalse(auth.consentBusy || auth.legalConsentBusy || auth.unverified)
        assertTrue(consent.accepted(token, ada.id))
    }

    @Test fun consentsThatAnswerLateAreStillUsed() {
        launch()
        answer(ME, 200, user())
        until("the consents are waited for") { auth.consentBusy && auth.legalConsentBusy }
        assertFalse(home)
        answer(LEGAL, 200, legal(true))
        until("Home") { home }
        answer(AI, 200, ai(true))
        until("AI consent told") { !auth.consentBusy }
        assertTrue(home)
        assertEquals(3, asked.size)
    }

    private fun assertRefusedAsBefore() {
        until("signed out") { auth.state is AuthSession.State.SignedOut }
        settle()
        assertEquals(AuthSession.State.SignedOut(app.getString(R.string.shell_auth_account_expired)), auth.state)
        assertNull(auth.token)
        assertNull(tokens.read())
        assertEquals("its account stays, and asks to sign in again", listOf(null), auth.savedAccounts.map { it.token })
        assertFalse(consent.accepted(token, ada.id))
        assertFalse(auth.aiAllowed)
        assertFalse(auth.legalConsentLoaded)
        assertNull(auth.consentError)
        assertNull(auth.legalConsentError)
        assertEquals("no other request, as ending the session would be", setOf(ME, AI, LEGAL), asked.map { it.path }.toSet())
        assertEquals(3, asked.size)
    }

    @Test fun aRefusedTokenSaysTheSameWhenTheConsentsAreRefusedFirst() {
        launch()
        answer(AI, 401)
        answer(LEGAL, 401)
        assertNothingToldYet()
        answer(ME, 401)
        assertRefusedAsBefore()
    }

    @Test fun aRefusedTokenSaysTheSameWhenTheConsentsAreRefusedLater() {
        launch()
        answer(ME, 401)
        until("signed out") { auth.state is AuthSession.State.SignedOut }
        answer(AI, 401)
        answer(LEGAL, 401)
        assertRefusedAsBefore()
    }

    @Test fun aRefusedTokenDropsConsentsThatWereAnswered() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(true))
        assertNothingToldYet()
        answer(ME, 401)
        assertRefusedAsBefore()
    }

    @Test fun anotherUserDropsTheConsents() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(true))
        assertNothingToldYet()
        answer(ME, 200, user("synthetic-grace"))
        assertRefusedAsBefore()
    }

    @Test fun aConsentRefusedForAConfirmedUserSignsOutAsBefore() {
        launch()
        answer(AI, 401)
        answer(LEGAL, 200, legal(true))
        assertNothingToldYet()
        answer(ME, 200, user())
        until("signed out") { auth.state is AuthSession.State.SignedOut }
        assertEquals(AuthSession.State.SignedOut("Your session has expired. Please sign in again."), auth.state)
        assertFalse(auth.legalConsentLoaded)
    }

    @Test fun anOfflineLaunchStaysSignedInAndTheNextResumeChecksAgain() {
        launch()
        // Even when only the user could not be read, the consents are not told without it.
        answer(LEGAL, 200, legal(true))
        answer(AI, OFFLINE)
        assertNothingToldYet()
        answer(ME, OFFLINE)
        until("unverified") { auth.unverified }
        settle()
        assertEquals(AuthSession.State.SignedIn(ada), auth.state)
        assertTrue(auth.aiAllowed)
        assertEquals(token, tokens.read())
        assertFalse(auth.legalConsentLoaded)
        assertEquals(app.getString(R.string.shell_auth_consent_load_failed), auth.legalConsentError)
        assertNull(auth.consentError)
        assertEquals(3, asked.size)

        auth.onHostResumed()
        answer(AI, 200, ai(true), nth = 2)
        answer(LEGAL, 200, legal(true), nth = 2)
        answer(ME, 200, user(), nth = 2)
        until("Home") { home }
        assertFalse(auth.unverified)
        assertEquals(6, asked.size)
    }

    @Test fun anOfflineLaunchWaitsForTheConnectionAndOpensHome() {
        launch()
        answer(ME, OFFLINE)
        until("waiting") { auth.waitingForConnection }
        auth.reconnect()
        auth.reconnect()
        assertTrue(auth.reconnecting)
        answer(ME, OFFLINE, nth = 2)
        until("still waiting") { !auth.reconnecting }
        assertTrue(auth.waitingForConnection)
        assertEquals("one retry at a time", 2, count(ME))
        for (nth in 1..2) { answer(AI, OFFLINE, nth = nth); answer(LEGAL, OFFLINE, nth = nth) }
        auth.reconnect()
        answer(AI, 200, ai(true), nth = 3)
        answer(LEGAL, 200, legal(true), nth = 3)
        answer(ME, 200, user(), nth = 3)
        until("Home") { home && !auth.reconnecting }
        assertFalse(auth.waitingForConnection)
    }

    @Test fun comingBackOfflineKeepsHome() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(true))
        answer(ME, 200, user())
        until("Home") { home }
        val revision = AiAccess.revision
        auth.onHostResumed()
        answer(AI, OFFLINE, nth = 2)
        answer(LEGAL, OFFLINE, nth = 2)
        until("unverified") { auth.unverified && !auth.consentBusy && !auth.legalConsentBusy }
        assertTrue(home)
        assertFalse(auth.waitingForConnection)
        assertEquals("the open chats were closed", revision, AiAccess.revision)
        auth.reconnect()
        answer(ME, 200, user(), nth = 2)
        answer(AI, 200, ai(true), nth = 3)
        answer(LEGAL, 200, legal(true), nth = 3)
        until("confirmed") { home && !auth.unverified && !auth.legalConsentBusy }
    }

    private fun keepTerms(user: String = ada.id, lists: Boolean = true) {
        LaunchTerms.preferences(app).remember(token, user)
        if (lists) LaunchLists.preferences(app).remember(token, LaunchLists.Lists(ai.nuphos.android.model.Team("team", "Example Labs")))
    }
    private val termsKept get() = LaunchTerms.preferences(app).accepted(token, ada.id)

    @Test fun aKeptAcceptanceOpensHomeOfflineAndIsConfirmedLater() {
        keepTerms()
        launch()
        assertTrue("Home waited for the server", home && auth.legalConsentFromDevice)
        answer(AI, OFFLINE); answer(LEGAL, OFFLINE); answer(ME, OFFLINE)
        until("unverified") { auth.unverified }
        settle()
        assertTrue(home && !auth.reconnecting && termsKept)
        auth.reconnect()
        answer(ME, 200, user(), nth = 2)
        answer(AI, 200, ai(true), nth = 2)
        answer(LEGAL, 200, legal(true), nth = 2)
        until("confirmed") { !auth.legalConsentFromDevice }
        settle()
        assertTrue(home && !auth.unverified && termsKept)
    }

    @Test fun termsAskedForCoverHomeThoughTheUserCannotBeRead() {
        keepTerms()
        launch()
        answer(LEGAL, 200, legal(false))
        until("the Terms cover Home") { !home }
        answer(AI, OFFLINE); answer(ME, OFFLINE)
        settle()
        assertFalse(home || auth.waitingForConnection || termsKept)
        assertEquals(false, auth.legalConsentStatus?.allAccepted)
    }

    @Test fun withdrawnAiConsentCoversHomeThoughTheUserCannotBeRead() {
        keepTerms()
        launch()
        answer(AI, 200, ai(false))
        until("the notice covers Home") { !home }
        answer(LEGAL, OFFLINE); answer(ME, OFFLINE)
        settle()
        assertFalse(home || auth.aiAllowed || termsKept)
    }

    @Test fun aRefusalCoversHomeOpenedFromTheDevice() {
        keepTerms()
        launch()
        LegalConsentRefresh.onForbidden(token, """{"error":{"code":"legal_consent_required"}}""")
        answer(LEGAL, OFFLINE, nth = 2)
        until("Home is covered") { !home && auth.waitingForConnection }
        answer(LEGAL, OFFLINE); answer(AI, OFFLINE); answer(ME, OFFLINE)
        settle()
        assertFalse(home || termsKept)
    }

    @Test fun aKeptAcceptanceNeedsItsAccountAndListsToShow() {
        keepTerms(user = "synthetic-other")
        launch()
        assertFalse(home)
    }

    @Test fun aKeptAcceptanceWithoutListsWaitsForTheServer() {
        keepTerms(lists = false)
        launch()
        assertFalse(home)
    }

    @Test fun onlyTheServersYesIsKept() {
        launch()
        answer(AI, 200, ai(true)); answer(LEGAL, 404); answer(ME, 200, user())
        until("Home") { home }
        assertFalse("an older server's silence was kept", termsKept)
        auth.loadLegalConsent()
        answer(LEGAL, 200, legal(true), nth = 2)
        until("kept") { termsKept }
        auth.signOut()
        settle()
        assertFalse(termsKept)
    }

    @Test fun pendingConsentIsNotAMissingConnection() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(false))
        answer(ME, 200, user())
        until("pending") { auth.legalConsentLoaded }
        auth.loadLegalConsent()
        answer(LEGAL, OFFLINE, nth = 2)
        until("the failure") { auth.legalConsentError != null }
        assertFalse(auth.waitingForConnection)
        assertFalse(home)
    }

    @Test fun withdrawnAiConsentKnownWithTheUserNeverShowsHome() {
        launch()
        answer(LEGAL, 200, legal(true))
        answer(AI, 200, ai(false))
        assertNothingToldYet()
        answer(ME, 200, user())
        until("legal consent told") { assertFalse("Home was shown", home); auth.legalConsentLoaded }
        settle()
        assertFalse(home)
        assertFalse(auth.aiAllowed)
        assertEquals(AccountApi.AI_CONSENT_VERSION, auth.consentVersion)
        assertFalse(consent.accepted(token, ada.id))
    }

    @Test fun withdrawnAiConsentThatAnswersLastEndsHomeAsSoonAsItArrives() {
        launch()
        answer(LEGAL, 200, legal(true))
        answer(ME, 200, user())
        until("Home") { home }
        answer(AI, 200, ai(false))
        until("Home ends") { !home }
        assertEquals("the answer is not asked for again", 3, asked.size)
        assertFalse(consent.accepted(token, ada.id))
    }

    @Test fun aLegalConsentFailureStillShowsItsScreen() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 500)
        assertNothingToldYet()
        answer(ME, 200, user())
        until("the failure") { auth.legalConsentError != null }
        assertEquals(app.getString(R.string.shell_auth_consent_load_failed), auth.legalConsentError)
        assertFalse(auth.legalConsentLoaded)
        assertFalse(auth.legalConsentBusy)
        assertFalse(home)
    }

    @Test fun missingLegalConsentStillAsksForIt() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(false))
        assertNothingToldYet()
        answer(ME, 200, user())
        until("legal consent told") { auth.legalConsentLoaded }
        assertFalse(auth.legalConsentAccepted)
        assertNotNull(auth.legalConsentStatus)
        assertFalse(home)
    }

    @Test fun anOlderServerWithoutLegalConsentStillOpensHome() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 404)
        assertNothingToldYet()
        answer(ME, 200, user())
        until("Home") { home }
        assertFalse(auth.legalConsentSupported)
    }

    @Test fun anOpenAppShowsTheNewConsentWhenTheServerRefusesAPost() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(true))
        answer(ME, 200, user())
        until("Home") { home }
        settle()

        val refusal = """{"error":{"code":"legal_consent_required"}}"""
        LegalConsentRefresh.onForbidden("other-account", refusal)
        LegalConsentRefresh.onForbidden(token, """{"error":{"code":"forbidden","message":"legal_consent_required"}}""")
        settle()
        assertEquals(1, count(LEGAL))
        assertTrue(home)

        LegalConsentRefresh.onForbidden(token, refusal)
        until("stale Home closes") { !home }
        answer(LEGAL, 200, legal(false), nth = 2)
        until("new consent displayed") { auth.legalConsentLoaded && !auth.legalConsentAccepted }
        assertFalse(home)
    }

    @Test fun aRefusalWithTheTermsOnScreenLeavesThemAsTheyAre() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(false))
        answer(ME, 200, user())
        until("the Terms") { auth.legalConsentLoaded }
        settle()
        LegalConsentRefresh.onForbidden(token, """{"error":{"code":"legal_consent_required"}}""")
        settle()
        assertTrue("the Terms left the screen", auth.legalConsentLoaded)
        assertEquals("asked again", 1, count(LEGAL))
    }

    @Test fun aBackgroundedAppChecksTheNewConsentWhenItResumes() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(true))
        answer(ME, 200, user())
        until("Home") { home }
        settle()

        auth.onHostResumed()
        answer(LEGAL, 200, legal(false), nth = 2)
        answer(AI, 200, ai(true), nth = 2)
        until("new consent displayed") { auth.legalConsentLoaded && !auth.legalConsentAccepted }
        assertFalse(home)
    }

    @Test fun aReadStartedByAResumeIsNeverOverwrittenByTheOlderOne() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(false))
        assertNothingToldYet()
        auth.onHostResumed()
        answer(AI, 200, ai(false), nth = 2)
        answer(LEGAL, 200, legal(true), nth = 2)
        until("the resume's answers") { auth.legalConsentLoaded && !auth.consentBusy }
        assertFalse(auth.aiAllowed)

        // As before, the confirmed user asks once more; the launch's own answers are older, and dropped.
        answer(ME, 200, user())
        until("asked again") { count(AI) == 3 && count(LEGAL) == 3 }
        settle()
        assertFalse("the older answer accepted AI", auth.aiAllowed)
        assertTrue("the older answer had no legal consent", auth.legalConsentAccepted)
        answer(AI, 200, ai(false), nth = 3)
        answer(LEGAL, 200, legal(true), nth = 3)
        until("told") { !auth.consentBusy && !auth.legalConsentBusy }
        assertFalse(auth.aiAllowed)
        assertTrue(auth.legalConsentAccepted)
    }

    @Test fun aiAccessRevokedWhileTheUserIsReadIsAskedAgain() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(true))
        assertNothingToldYet()
        AiAccess.revoke() // As when the server refuses a request for want of AI consent.
        answer(ME, 200, user())
        until("legal consent told") { auth.legalConsentLoaded }
        assertFalse("the answer from before does not grant again", auth.aiAllowed)
        answer(AI, 200, ai(true), nth = 2)
        until("Home") { home }
        assertEquals(1, count(LEGAL))
    }

    @Test fun leavingTheAccountDropsItsAnswers() {
        launch()
        answer(AI, 200, ai(true))
        answer(LEGAL, 200, legal(false))
        assertNothingToldYet()
        auth.addAccount()
        answer(ME, 200, user())
        settle()
        assertEquals(AuthSession.State.SignedOut(null), auth.state)
        assertFalse(auth.legalConsentLoaded)
        assertNull(auth.legalConsentStatus)
        assertNull(auth.consentVersion)
        assertFalse(AiAccess.allows(token))
        assertEquals(3, asked.size)
    }

    private companion object {
        const val OFFLINE = 0
        const val ME = "/auth/me"
        const val AI = "/auth/ai-consent"
        const val LEGAL = "/auth/legal-consent"
    }
}
