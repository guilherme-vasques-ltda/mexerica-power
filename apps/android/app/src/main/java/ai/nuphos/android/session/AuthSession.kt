// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import android.app.Activity
import android.app.Application
import ai.nuphos.android.R
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.AccountApi
import ai.nuphos.android.mexerica.legal.LegalConsentApi
import ai.nuphos.android.mexerica.legal.LegalConsentRefresh
import ai.nuphos.android.mexerica.legal.LegalConsentStatus
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.NuphosWeb
import ai.nuphos.android.data.DisposableEmailException
import ai.nuphos.android.data.NativeLogin
import ai.nuphos.android.data.SavedAccount
import ai.nuphos.android.data.SavedAccounts
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.model.AIConsent
import ai.nuphos.android.model.NuphosUser
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.Job
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

/**
 * Source of truth for who is signed in. One instance lives for the app's
 * lifetime; screens read [state] from it.
 */
class AuthSession(
    private val app: Application,
    private val tokenStore: TokenStore,
    private val launchConsent: LaunchConsent = LaunchConsent.preferences(app),
    private val launchLists: LaunchLists = LaunchLists.preferences(app),
    private val launchChats: LaunchChats = LaunchChats.cache(app),
    private val launchTerms: LaunchTerms = LaunchTerms.preferences(app),
) {
    sealed class State {
        data object Restoring : State()
        data class SignedOut(val error: String?) : State()
        data object SigningIn : State()
        data class SignedIn(val user: NuphosUser) : State()
    }

    var state: State by mutableStateOf(State.Restoring)
        private set
    var token: String? = null
        private set

    /** Fixture builds only (benchmarks): signed in with a synthetic token and no backend round trip. */
    internal fun adoptSynthetic(token: String, user: NuphosUser) {
        this.token = token
        state = State.SignedIn(user)
    }

    var serverOrigin: String by mutableStateOf(BackendOrigin.current)
        private set

    /** The server can only change at the signed-out boundary. */
    fun selectServer(address: String) {
        check(state is State.SignedOut) { "Sign out before changing servers." }
        val origin = BackendOrigin.normalize(address)
        if (origin == serverOrigin) return
        useServer(origin)
        cancelLogin()
        beginIdentity()
        clearToken()
        state = State.SignedOut(null)
    }

    private fun useServer(origin: String) {
        if (origin == serverOrigin) return
        check(app.getSharedPreferences("nuphos.backend", Application.MODE_PRIVATE)
            .edit().putString("origin", origin).commit()) { "Could not save the server address." }
        (app as? ai.nuphos.android.NuphosApplication)?.conversationLinks?.clear()
        (app as? ai.nuphos.android.NuphosApplication)?.driveLinks?.clear()
        BackendOrigin.select(origin)
        serverOrigin = origin
    }

    /** Every account kept on this device; the current one holds [token]. */
    var savedAccounts: List<SavedAccount> by mutableStateOf(emptyList())
        private set
    /** While adding an account, the one that Cancel returns to. */
    var addingFrom: String? by mutableStateOf(null)
        private set

    private fun saveAccounts(next: List<SavedAccount>) {
        tokenStore.accounts = next
        savedAccounts = next
        retainKept(next.mapNotNull { it.token } + listOfNotNull(token))
    }

    /** Copies of lists and chats belong to a login saved here: signing in again replaces it. */
    private fun retainKept(tokens: List<String>) {
        scope.launch(Dispatchers.IO) {
            launchLists.retain(tokens)
            launchChats.retain(tokens)
        }
    }

    /** Starts a sign-in beside the current account, which stays saved. */
    fun addAccount(origin: String = serverOrigin) {
        if (state is State.SigningIn) return
        val current = token?.let { t -> savedAccounts.firstOrNull { it.token == t }?.id }
        beginIdentity()
        cancelLogin()
        token = null
        useServer(origin)
        addingFrom = current ?: addingFrom
        state = State.SignedOut(null)
    }

    fun cancelAddAccount() {
        val back = addingFrom ?: return
        addingFrom = null
        selectAccount(back)
    }

    /** Switching never ends the previous session on the server; it stays saved. */
    fun selectAccount(id: String) {
        val account = savedAccounts.firstOrNull { it.id == id } ?: return
        val saved = account.token ?: return addAccount(account.origin)
        if (state is State.SigningIn || (saved == token && state is State.SignedIn)) return
        beginIdentity()
        cancelLogin()
        token = null
        addingFrom = null
        useServer(account.origin)
        BackendOrigin.bind(saved, account.origin)
        tokenStore.write(saved)
        state = State.Restoring
        val expected = generation
        scope.launch {
            // Let the previous account's queued private-draft deletion finish first.
            try { awaitIdentityCleanup?.invoke() } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (generation == expected) state = State.SignedOut(app.getString(R.string.shell_auth_cleanup_failed))
                return@launch
            }
            if (generation == expected) restore()
        }
    }

    /** Signs one account out; the current one goes through [signOut]. */
    fun removeAccount(id: String) {
        val account = savedAccounts.firstOrNull { it.id == id } ?: return
        if (account.token != null && account.token == token) return signOut()
        ai.nuphos.android.mexerica.offline.OfflineSends.forget(id)
        saveAccounts(SavedAccounts.forget(savedAccounts, id))
        if (addingFrom == id) addingFrom = null
        account.token?.let { ended ->
            launchLists.forget(ended)
            launchChats.forget(ended)
            BackendOrigin.bind(ended, account.origin)
            scope.launch { AccountApi(ended).endSession() }
        }
    }

    val user: NuphosUser?
        get() = (state as? State.SignedIn)?.user

    var generation: Long by mutableStateOf(0L)
        private set
    var consentVersion: String? by mutableStateOf(null)
        private set
    var consentBusy by mutableStateOf(false)
        private set
    var legalConsentStatus: LegalConsentStatus? by mutableStateOf(null)
        private set
    var legalConsentSupported by mutableStateOf(true)
        private set
    var legalConsentLoaded by mutableStateOf(false)
        private set
    var legalConsentBusy by mutableStateOf(false)
        private set
    var legalConsentError: String? by mutableStateOf(null)
        private set
    val legalConsentAccepted: Boolean
        get() = !legalConsentSupported || legalConsentFromDevice || (legalConsentStatus?.allAccepted == true)
    /** Home opened on the acceptance this device saw the server confirm, and the server has not answered since. */
    var legalConsentFromDevice by mutableStateOf(false)
        private set
    private var legalConsentRequest = 0L
    var consentError: String? by mutableStateOf(null)
        private set
    private var languageWrite: kotlinx.coroutines.Job? = null
    var languageSyncFailed by mutableStateOf(false)
        private set
    var profileError: String? by mutableStateOf(null)
        private set
    /** Home opened from the saved account, and the server has not answered for it yet. */
    var unverified by mutableStateOf(false)
        private set
    /** The token whose AI access came from [launchConsent] and the server has not confirmed. */
    private var launchGrant: String? = null
    /** A sign-in that needs the account's second factor; the sign-in screen asks for the code. */
    var mfaChallenge: String? by mutableStateOf(null)
        private set
    val aiAllowed: Boolean get() = token?.let { AiAccess.allows(it) } == true
    val composerDrafts = ComposerDrafts(ai.nuphos.android.mexerica.compose.KeptDrafts(
        java.io.File(app.noBackupFilesDir, "composer-drafts-v1"), ai.nuphos.android.mexerica.compose.KeystoreDraftCipher()))
    val runtimeSelections = RuntimeSelections()
    var workspaceWriteReview = WorkspaceWriteReview()
        private set
    private var consentRequest = 0L

    var onIdentityReset: () -> Unit = {}
    /** Optional durable cleanup barrier; the application supplies its ordered shared-draft actor. */
    var awaitIdentityCleanup: (suspend () -> Unit)? = null
    /** Runs before a sign-out ends its session on the server, for work that still needs the token. */
    var beforeSessionEnd: suspend () -> Unit = {}

    private fun beginIdentity(preserveDrafts: Boolean = false): Long {
        languageWrite?.cancel()
        languageWrite = null
        languageSyncFailed = false
        if (state !is State.Restoring) onIdentityReset()
        if (!preserveDrafts) {
            composerDrafts.clear()
            // Starting another identity must not inherit the prior account's billable key,
            // including after restoration failed because of a transient network error.
            app.deleteSharedPreferences("nuphos.voice")
        }
        composerDrafts.onIdentity(null)
        runtimeSelections.clear()
        workspaceWriteReview = WorkspaceWriteReview()
        generation++
        consentRequest++
        consentVersion = null
        consentError = null
        consentBusy = false
        legalConsentRequest++
        legalConsentStatus = null
        legalConsentSupported = true
        legalConsentLoaded = false
        legalConsentFromDevice = false
        legalConsentBusy = false
        legalConsentError = null
        profileError = null
        unverified = false
        launchGrant = null
        AiAccess.revoke()
        return generation
    }

    private fun matches(expected: Long, expectedToken: String) =
        generation == expected && token == expectedToken && state is State.SignedIn

    fun loadAIConsent() = loadAIConsent { AccountApi(it).consent() }

    private fun loadAIConsent(read: suspend (String) -> AIConsent) {
        val current = token ?: return
        val expected = generation
        val request = ++consentRequest
        val revision = AiAccess.revision
        consentBusy = true
        consentError = null
        scope.launch {
            try {
                val result = read(current)
                if (!matches(expected, current) || request != consentRequest) return@launch
                if (AiAccess.revision != revision) {
                    consentVersion = null
                    consentError = app.getString(R.string.shell_auth_ai_access_changed)
                    return@launch
                }
                consentVersion = result.version
                if (launchGrant == current) launchGrant = null
                if (result.version == AccountApi.AI_CONSENT_VERSION && result.accepted) {
                    if (!AiAccess.grantIfCurrent(current, revision)) {
                        consentVersion = null
                        consentError = app.getString(R.string.shell_auth_ai_access_changed)
                    } else user?.let { launchConsent.remember(current, it.id, result.version) }
                } else {
                    forgetConsents()
                    composerDrafts.clear()
                    onIdentityReset()
                    runtimeSelections.clear()
                    AiAccess.revoke()
                    if (result.version != AccountApi.AI_CONSENT_VERSION) {
                        consentError = app.getString(R.string.shell_auth_privacy_notice_changed)
                    }
                }
            } catch (_: NuphosApi.Failure.Unauthorized) {
                if (matches(expected, current) && request == consentRequest) signOut(NuphosApi.Failure.Unauthorized.message)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                if (!matches(expected, current) || request != consentRequest) return@launch
                if ((launchGrant == current || (connectionLost(e) && knownAccepted(current))) && AiAccess.allows(current)) {
                    // Offline launch: Home opened from the consent this device saw accepted stays.
                    unverified = true
                } else {
                    AiAccess.revoke()
                    consentVersion = null
                    consentError = app.getString(R.string.shell_auth_consent_load_failed)
                }
            } finally {
                if (generation == expected && request == consentRequest) consentBusy = false
            }
        }
    }

    private fun adopted(current: String, result: LegalConsentStatus?) {
        legalConsentFromDevice = false
        legalConsentLoaded = true
        // Null is an older server, which says nothing about the Terms.
        if (result?.allAccepted == true) user?.let { launchTerms.remember(current, it.id) }
        else if (result != null) launchTerms.clear()
    }

    /** The server confirmed this login's Terms and AI consent, and nothing it said since undid them. */
    private fun knownAccepted(current: String) = legalConsentLoaded && legalConsentAccepted &&
        user?.let { launchTerms.accepted(current, it.id) && launchConsent.accepted(current, it.id) } == true

    fun loadLegalConsent() = loadLegalConsent { LegalConsentApi(it).read() }

    private fun loadLegalConsent(read: suspend (String) -> LegalConsentStatus?) {
        val current = token ?: return
        val expected = generation
        val request = ++legalConsentRequest
        legalConsentBusy = true
        legalConsentError = null
        scope.launch {
            try {
                val result = read(current)
                if (!matches(expected, current) || request != legalConsentRequest) return@launch
                if (result == null) {
                    legalConsentSupported = false
                    legalConsentStatus = null
                } else {
                    legalConsentSupported = true
                    legalConsentStatus = result
                }
                adopted(current, result)
            } catch (_: NuphosApi.Failure.Unauthorized) {
                if (matches(expected, current) && request == legalConsentRequest) signOut(NuphosApi.Failure.Unauthorized.message)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                if (!matches(expected, current) || request != legalConsentRequest) return@launch
                // Home stays on what the server last confirmed, and is asked about again.
                if (knownAccepted(current)) unverified = true
                else legalConsentError = app.getString(R.string.shell_auth_consent_load_failed)
            } finally {
                if (generation == expected && request == legalConsentRequest) {
                    legalConsentBusy = false
                    reconnectingAs = null
                }
            }
        }
    }

    fun acceptLegalConsent(termsVersion: String, privacyVersion: String) {
        val current = token ?: return
        if (legalConsentBusy) return
        val expected = generation
        val request = ++legalConsentRequest
        legalConsentBusy = true
        legalConsentError = null
        scope.launch {
            try {
                val result = LegalConsentApi(current).save(
                    termsVersion = termsVersion,
                    termsAccepted = true,
                    privacyVersion = privacyVersion,
                    privacyAccepted = true,
                )
                if (!matches(expected, current) || request != legalConsentRequest) return@launch
                legalConsentSupported = true
                legalConsentStatus = result
                adopted(current, result)
            } catch (_: NuphosApi.Failure.Unauthorized) {
                if (matches(expected, current) && request == legalConsentRequest) signOut(NuphosApi.Failure.Unauthorized.message)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                if (!matches(expected, current) || request != legalConsentRequest) return@launch
                legalConsentError = app.getString(R.string.shell_auth_consent_save_failed)
            } finally {
                if (generation == expected && request == legalConsentRequest) legalConsentBusy = false
            }
        }
    }

    fun setAIConsent(accepted: Boolean) {
        val current = token ?: return
        if (consentBusy || consentVersion != AccountApi.AI_CONSENT_VERSION) return
        val expected = generation
        val request = ++consentRequest
        val revision = AiAccess.revision
        consentBusy = true
        consentError = null
        scope.launch {
            try {
                val result = AccountApi(current).setConsent(accepted)
                if (!matches(expected, current) || request != consentRequest) return@launch
                if (AiAccess.revision != revision) {
                    consentVersion = null
                    consentError = app.getString(R.string.shell_auth_ai_access_changed)
                    return@launch
                }
                consentVersion = result.version
                if (result.version == AccountApi.AI_CONSENT_VERSION && result.accepted == accepted) {
                    if (accepted) {
                        if (!AiAccess.grantIfCurrent(current, revision)) {
                            consentVersion = null
                            consentError = app.getString(R.string.shell_auth_ai_access_changed)
                        } else user?.let { launchConsent.remember(current, it.id, result.version) }
                    } else {
                        forgetConsents()
                        composerDrafts.clear()
                        onIdentityReset()
                        runtimeSelections.clear()
                        AiAccess.revokeIfCurrent(current, revision)
                    }
                } else {
                    forgetConsents()
                    AiAccess.revoke()
                    consentError = app.getString(R.string.shell_auth_consent_unconfirmed)
                }
            } catch (_: NuphosApi.Failure.Unauthorized) {
                if (matches(expected, current)) signOut(NuphosApi.Failure.Unauthorized.message)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                if (matches(expected, current) && request == consentRequest) consentError = e.message ?: app.getString(R.string.shell_auth_consent_save_failed)
            } finally {
                if (generation == expected && request == consentRequest) consentBusy = false
            }
        }
    }

    /** Uploads a profile photo, or removes it with `null`. */
    suspend fun setAvatar(image: ByteArray?): Boolean {
        val current = token ?: return false
        val expected = generation
        val id = user?.id ?: return false
        profileError = null
        return try {
            val updated = AccountApi(current).setAvatar(image)
            if (!matches(expected, current) || updated.id != id) false
            else { state = State.SignedIn(updated); true }
        } catch (_: NuphosApi.Failure.Unauthorized) {
            if (matches(expected, current)) signOut(NuphosApi.Failure.Unauthorized.message)
            false
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            if (matches(expected, current)) profileError = e.message ?: app.getString(R.string.shell_auth_photo_failed)
            false
        }
    }

    suspend fun updateProfile(name: String, username: String, avatarURL: String): Boolean {
        val current = token ?: return false
        val expected = generation
        val id = user?.id ?: return false
        profileError = null
        return try {
            val updated = AccountApi(current).updateProfile(name, username, avatarURL)
            if (!matches(expected, current) || updated.id != id) false
            else { state = State.SignedIn(updated); true }
        } catch (_: NuphosApi.Failure.Unauthorized) {
            if (matches(expected, current)) signOut(NuphosApi.Failure.Unauthorized.message)
            false
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            if (matches(expected, current)) profileError = if (e is NuphosApi.Failure.Http && e.code == 409)
                app.getString(R.string.shell_auth_username_taken) else e.message ?: app.getString(R.string.shell_auth_profile_failed)
            false
        }
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    /** The Terms could not be read and none is known to be pending: there is nothing to accept, only a connection to wait for. */
    val waitingForConnection get() = legalConsentError != null && legalConsentStatus?.allAccepted != false
    private var reconnectingAs: Long? by mutableStateOf(null)
    private var reconnectingCovers = false
    /** The waiting screen stays while the server is asked again. */
    val reconnecting get() = reconnectingAs == generation && reconnectingCovers

    /** Asks again for what the missing connection kept from being read. */
    fun reconnect() {
        val current = token ?: return
        val id = user?.id ?: return
        if (!(waitingForConnection || unverified) || reconnectingAs == generation) return
        reconnectingCovers = waitingForConnection
        reconnectingAs = generation
        if (unverified) verify(generation, current, id)
        else {
            if (!consentBusy) loadAIConsent()
            loadLegalConsent()
        }
    }

    init {
        scope.launch {
            LegalConsentRefresh.notices.collect { refusedToken ->
                // Terms already known to be pending stay as they are: a kept message is refused again and again until they are accepted.
                if (refusedToken == token && legalConsentStatus?.allAccepted != false && (!legalConsentBusy || legalConsentLoaded)) {
                    legalConsentLoaded = false
                    legalConsentFromDevice = false
                    launchTerms.clear()
                    loadLegalConsent()
                }
            }
        }
    }

    private var customTabsOpen = false
    private var loginAttempt: NativeLogin? = null
    private var loginJob: Job? = null
    private var loginResumed: CompletableDeferred<Unit>? = null

    fun restore() {
        if (state is State.SigningIn || (state is State.SignedIn && token != null) || addingFrom != null) return
        val expected = beginIdentity(preserveDrafts = true)
        scope.launch {
            val (saved, accounts, lists) = withContext(Dispatchers.IO) {
                val saved = tokenStore.read()
                Triple(saved, tokenStore.accounts, saved?.let(launchLists::read) != null)
            }
            if (generation != expected) return@launch
            savedAccounts = accounts
            retainKept(accounts.mapNotNull { it.token } + listOfNotNull(saved))
            if (saved == null) {
                composerDrafts.clear()
                forgetConsents()
                state = State.SignedOut(null)
                return@launch
            }
            token = saved
            val account = accounts.firstOrNull { it.token == saved }
            if (account != null && launchConsent.accepted(saved, account.user.id)) {
                // Open Home from what this device knows, then check it with the server.
                AiAccess.activate(saved)
                AiAccess.grantIfCurrent(saved, AiAccess.revision)
                launchGrant = saved
                consentVersion = AccountApi.AI_CONSENT_VERSION
                composerDrafts.onIdentity(account.user.id)
                if (lists && launchTerms.accepted(saved, account.user.id)) {
                    legalConsentFromDevice = true
                    legalConsentLoaded = true
                }
                state = State.SignedIn(account.user)
                verify(expected, saved, account.user.id)
                return@launch
            }
            try {
                val restored = NuphosApi.currentUser(saved)
                if (generation != expected) return@launch
                enter(restored, saved)
            } catch (_: NuphosApi.Failure.Unauthorized) {
                if (generation != expected) return@launch
                saveAccounts(SavedAccounts.expire(savedAccounts, saved))
                clearToken()
                state = State.SignedOut(null)
            } catch (_: Exception) {
                if (generation != expected) return@launch
                state = State.SignedOut(app.getString(R.string.shell_auth_unreachable))
            }
        }
    }

    /** Checks a Home opened from the saved account. Only a refused token or another user signs out. */
    private fun verify(expected: Long, saved: String, userId: String) {
        scope.launch {
            // Both consents are asked beside the user, and told only once the user is confirmed:
            // until then neither an answer nor a failure of theirs decides anything.
            val aiRequest = consentRequest
            val legalRequest = legalConsentRequest
            val revision = AiAccess.revision
            val ai = async { runCatching { AccountApi(saved).consent() } }
            val legal = async { runCatching { LegalConsentApi(saved).read() } }
            // Except a "no" with Home already open: it covers Home at once, whoever answers first.
            if (legalConsentLoaded && legalConsentAccepted) {
                launch {
                    val no = legal.await().getOrNull()?.takeIf { !it.allAccepted } ?: return@launch
                    if (matches(expected, saved) && legalRequest == legalConsentRequest) loadLegalConsent { no }
                }
                launch {
                    val no = ai.await().getOrNull()?.takeIf { !it.accepted } ?: return@launch
                    if (matches(expected, saved) && aiRequest == consentRequest && revision == AiAccess.revision) loadAIConsent { no }
                }
            }
            try {
                val confirmed = NuphosApi.currentUser(saved)
                if (!matches(expected, saved)) return@launch
                if (confirmed.id != userId) throw NuphosApi.Failure.Unauthorized
                tokenStore.write(saved)
                saveAccounts(SavedAccounts.remember(savedAccounts, BackendOrigin.forToken(saved), confirmed, saved))
                unverified = false
                state = State.SignedIn(confirmed)
                // A consent asked, saved or revoked since then is newer than these answers: ask again.
                if (aiRequest == consentRequest && revision == AiAccess.revision) loadAIConsent { ai.await().getOrThrow() }
                else loadAIConsent()
                if (legalRequest == legalConsentRequest) loadLegalConsent { legal.await().getOrThrow() }
                else loadLegalConsent()
            } catch (_: NuphosApi.Failure.Unauthorized) {
                if (!matches(expected, saved)) return@launch
                // As before Home opened early: the refused token is dropped, and its account asks to sign in again.
                beginIdentity()
                saveAccounts(SavedAccounts.expire(savedAccounts, saved))
                clearToken()
                state = State.SignedOut(app.getString(R.string.shell_auth_account_expired))
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                // Offline: the Home opened from the saved account stays, and the next resume checks again.
                if (matches(expected, saved)) {
                    unverified = true
                    reconnectingAs = null
                    if (!legalConsentLoaded) {
                        legalConsentError = app.getString(R.string.shell_auth_consent_load_failed)
                    }
                }
            }
        }
    }

    fun signIn(activity: Activity, provider: NuphosWeb.Provider) {
        if (state !is State.SignedOut) return
        val expected = beginIdentity()
        val origin = serverOrigin
        state = State.SigningIn
        customTabsOpen = false
        val resumed = CompletableDeferred<Unit>()
        loginResumed = resumed
        loginJob = scope.launch {
            var attempt: NativeLogin? = null
            try {
                attempt = NativeLogin()
                loginAttempt = attempt
                val url = withContext(Dispatchers.IO) { attempt.register(provider) }
                if (generation != expected || state !is State.SigningIn) return@launch
                if (activity.isFinishing || activity.isDestroyed) throw ActivityNotFoundException()
                val tabs = CustomTabsIntent.Builder()
                    .setShowTitle(true)
                    .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
                    .build()
                tabs.intent.addFlags(Intent.FLAG_ACTIVITY_NO_HISTORY)
                customTabsOpen = true
                tabs.launchUrl(activity, Uri.parse(url))
                val code = withContext(Dispatchers.IO) { attempt.awaitDelivery() }
                ensureActive()
                if (generation != expected || state !is State.SigningIn || loginAttempt !== attempt) return@launch
                // Only a validated loopback delivery may bring the host back. This
                // intent carries no code or token; redemption still waits for onResume.
                if (!activity.isFinishing && !activity.isDestroyed) {
                    try {
                        activity.startActivity(Intent(activity, ai.nuphos.android.MainActivity::class.java).apply {
                            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                        })
                    } catch (_: ActivityNotFoundException) {
                        // Keep the callback page's manual return link as a fallback.
                    } catch (_: SecurityException) {
                        // Browser/OS policy may require the user to return manually.
                    }
                }
                if (withTimeoutOrNull(5 * 60 * 1000L) { resumed.await(); true } != true) {
                    throw java.net.SocketTimeoutException("Sign-in expired. Please try again.")
                }
                val received = withContext(Dispatchers.IO) { attempt.redeem(code) }
                ensureActive()
                if (generation != expected || serverOrigin != origin) return@launch
                BackendOrigin.bind(received, origin)
                val user = NuphosApi.currentUser(received)
                ensureActive()
                if (generation != expected || state !is State.SigningIn || loginAttempt !== attempt) return@launch
                enter(user, received)
            } catch (e: CancellationException) {
                throw e
            } catch (_: ActivityNotFoundException) {
                if (generation == expected) state = State.SignedOut(app.getString(R.string.shell_auth_window_failed))
            } catch (_: DisposableEmailException) {
                if (generation == expected) state = State.SignedOut(app.getString(R.string.shell_email_disposable))
            } catch (e: NuphosApi.Failure.MfaRequired) {
                if (generation == expected) askForMfa(e.challenge)
            } catch (_: Exception) {
                if (generation == expected) state = State.SignedOut(app.getString(R.string.shell_auth_secure_incomplete))
            } finally {
                attempt?.close()
                if (loginAttempt === attempt) {
                    loginAttempt = null
                    loginJob = null
                    loginResumed = null
                    customTabsOpen = false
                }
            }
        }
    }

    fun passwordSignIn(email: String, password: String) = credentialSignIn(email, password, true)

    fun emailSignIn(email: String, code: String) = credentialSignIn(email, code, false)

    /** Editing after a failed attempt clears its message, as on iOS. */
    fun dismissSignInError() {
        val current = state
        if (current is State.SignedOut && current.error != null) state = State.SignedOut(null)
    }

    fun cancelCredentialSignIn() {
        if (state is State.SigningIn && loginAttempt == null) signOut()
    }

    private fun credentialSignIn(email: String, credential: String, password: Boolean) =
        finishSignIn(password, onRefused = null) {
            if (password) AccountApi("").passwordSignIn(email, credential)
            else AccountApi("").emailSignIn(email, credential)
        }

    private fun askForMfa(challenge: String) {
        mfaChallenge = challenge
        state = State.SignedOut(null)
    }

    /** The second step of a sign-in that asked for it. [onRefused] hears why a code was not accepted. */
    fun verifyMfa(code: String, onRefused: (String) -> Unit) {
        val challenge = mfaChallenge ?: return
        finishSignIn(password = false, onRefused = onRefused) {
            AccountApi("").verifyMfa(challenge, code).also { mfaChallenge = null }
        }
    }

    /** The same step answered with a passkey ([ai.nuphos.android.data.Passkeys.answer]). */
    fun verifyMfaPasskey(answer: kotlinx.serialization.json.JsonElement, onRefused: (String) -> Unit) {
        val challenge = mfaChallenge ?: return
        finishSignIn(password = false, onRefused = onRefused) {
            AccountApi("").verifyMfaPasskey(challenge, answer).also { mfaChallenge = null }
        }
    }

    fun cancelMfa() { mfaChallenge = null }

    private fun finishSignIn(password: Boolean, onRefused: ((String) -> Unit)?, obtain: suspend () -> String) {
        if (state !is State.SignedOut) return
        val expected = beginIdentity()
        val origin = serverOrigin
        state = State.SigningIn
        loginJob = scope.launch {
            try {
                val received = try {
                    obtain()
                } catch (e: NuphosApi.Failure.MfaRequired) {
                    if (generation == expected) askForMfa(e.challenge)
                    return@launch
                } catch (e: NuphosApi.Failure.Http) {
                    if (onRefused == null) throw e
                    if (generation == expected) { state = State.SignedOut(null); onRefused(errorText(e) ?: e.message) }
                    return@launch
                } catch (_: NuphosApi.Failure.Unauthorized) {
                    if (generation == expected) state = State.SignedOut(if (password) app.getString(R.string.shell_auth_wrong_password) else app.getString(R.string.shell_auth_code_expired))
                    onRefused?.invoke(app.getString(R.string.shell_auth_code_invalid))
                    return@launch
                }
                ensureActive()
                if (generation != expected || serverOrigin != origin) return@launch
                BackendOrigin.bind(received, origin)
                val user = NuphosApi.currentUser(received)
                ensureActive()
                if (generation != expected || state !is State.SigningIn) return@launch
                enter(user, received)
            } catch (e: CancellationException) {
                throw e
            } catch (_: NuphosApi.Failure.Unauthorized) {
                if (generation == expected) state = State.SignedOut(NuphosApi.Failure.Unauthorized.message)
                onRefused?.invoke(NuphosApi.Failure.Unauthorized.message)
            } catch (e: NuphosApi.Failure.Http) {
                val known = errorText(e)
                onRefused?.invoke(known ?: e.message)
                if (generation == expected) state = State.SignedOut(known ?: if (password) e.message else when (e.code) {
                    400 -> app.getString(R.string.shell_auth_code_rejected)
                    429 -> app.getString(R.string.shell_auth_too_many_attempts)
                    else -> app.getString(R.string.shell_auth_email_incomplete)
                })
            } catch (_: Exception) {
                if (generation == expected) state = State.SignedOut(app.getString(R.string.shell_auth_incomplete))
                onRefused?.invoke(app.getString(R.string.shell_auth_incomplete_connection))
            } finally {
                if (generation == expected) loginJob = null
            }
        }
    }

    /** The sign-in errors the server names with a code, in the app's language. Unknown codes keep the server's message. */
    private fun errorText(e: NuphosApi.Failure.Http): String? = when (e.errorCode) {
        "invalid_mfa_code" -> app.getString(R.string.shell_auth_mfa_invalid)
        "mfa_too_many_attempts" -> app.getString(R.string.shell_auth_mfa_too_many)
        "mfa_challenge_expired" -> app.getString(R.string.shell_sign_in_expired)
        NuphosWeb.DISPOSABLE_EMAIL_ERROR -> app.getString(R.string.shell_email_disposable)
        else -> null
    }

    /** A browser return only changes focus. An intent can never supply identity. */
    fun handleCallback(uri: Uri): Boolean = NuphosWeb.isReturnIntent(uri)

    /** Called from [Activity.onResume] after Custom Tabs returns. */
    fun onHostResumed() {
        val current = token
        val signedIn = user
        if (waitingForConnection || (unverified && current != null && signedIn != null)) reconnect()
        else if (state is State.SignedIn) {
            if (!consentBusy) loadAIConsent()
            if (!legalConsentBusy) loadLegalConsent()
        }
        if (state is State.SigningIn && loginAttempt?.receivedCallback == true) loginResumed?.complete(Unit)
        if (state is State.SigningIn && customTabsOpen && loginAttempt?.receivedCallback != true) {
            cancelLogin()
            beginIdentity()
            state = State.SignedOut(null)
        }
    }

    private fun cancelLogin() {
        loginAttempt?.close()
        loginAttempt = null
        loginJob?.cancel()
        loginJob = null
        loginResumed = null
        customTabsOpen = false
    }

    fun refreshUser() {
        val token = token ?: return
        if (state !is State.SignedIn) return
        val expected = generation
        scope.launch {
            try {
                val refreshed = NuphosApi.currentUser(token)
                if (matches(expected, token) && refreshed.id == user?.id) state = State.SignedIn(refreshed)
            } catch (_: NuphosApi.Failure.Unauthorized) {
                if (matches(expected, token)) signOut(NuphosApi.Failure.Unauthorized.message)
            } catch (_: Exception) {
                // Keep showing what we have.
            }
        }
    }

    /** A verified session becomes the current account and stays saved for switching. */
    private fun enter(user: NuphosUser, received: String) {
        tokenStore.write(received)
        saveAccounts(SavedAccounts.remember(savedAccounts, BackendOrigin.forToken(received), user, received))
        token = received
        addingFrom = null
        AiAccess.activate(received)
        composerDrafts.onIdentity(user.id)
        state = State.SignedIn(user)
        loadAIConsent()
        loadLegalConsent()
        syncPickedLanguage(user)
    }

    /**
     * Saves this device's language on the account (MEP-402), so server errors
     * and push follow it everywhere. Best effort: sign-in already succeeded.
     */
    private fun syncPickedLanguage(user: NuphosUser) {
        val picked = ai.nuphos.android.data.OnboardingLanguage.code(
            app.resources.configuration.locales[0] ?: java.util.Locale.getDefault()
        )
        val saved = user.language.takeIf { it.isNotEmpty() }
            ?.let { ai.nuphos.android.data.OnboardingLanguage.code(java.util.Locale.forLanguageTag(it)) }

        if (picked == saved) return
        saveLanguage(picked)
    }

    fun saveLanguage(code: String) {
        val current = token ?: return
        val expected = generation
        val previous = languageWrite
        languageSyncFailed = false
        languageWrite = scope.launch {
            previous?.join()
            if (generation != expected || token != current) return@launch
            val failed = runCatching { AccountApi(current).updateLanguage(code) }.isFailure
            if (generation == expected && token == current) languageSyncFailed = failed
        }
    }

    fun signOut(error: String? = null) {
        val ended = token
        // Every sign-out with an error is a rejected session; its kept messages wait for the next sign-in.
        if (ended != null && error == null) ai.nuphos.android.mexerica.offline.OfflineSends.forget(savedAccounts.firstOrNull { it.token == ended }?.id)
        if (ended != null) saveAccounts(SavedAccounts.signedOut(savedAccounts, ended, rejected = error != null))
        addingFrom = null
        val expected = beginIdentity()
        // Signed out here at once; ending the session on the server is best effort.
        if (ended != null) scope.launch {
            beforeSessionEnd()
            AccountApi(ended).endSession()
        }
        customTabsOpen = false
        cancelLogin()
        clearToken()
        val cleanup = awaitIdentityCleanup
        if (cleanup == null) state = State.SignedOut(error)
        else {
            // Hide authenticated UI immediately, but do not acknowledge logout before queued private-draft deletion.
            state = State.Restoring
            scope.launch {
                val cleanupError = try { cleanup(); null }
                catch (failure: Exception) {
                    if (failure is kotlinx.coroutines.CancellationException) throw failure
                    app.getString(R.string.shell_auth_signed_out_cleanup_failed)
                }
                if (generation == expected && token == null) state = State.SignedOut(cleanupError ?: error)
            }
        }
    }

    private fun connectionLost(e: Exception) =
        e is NuphosApi.Failure.Offline || e is NuphosApi.Failure.Unreachable || e is NuphosApi.Failure.TimedOut

    private fun forgetConsents() {
        launchConsent.clear()
        launchTerms.clear()
    }

    private fun clearToken() {
        onIdentityReset()
        // Remove BYOK credentials without needing to decrypt a broken keystore.
        app.deleteSharedPreferences("nuphos.voice")
        composerDrafts.clear()
        forgetConsents()
        token?.let(launchLists::forget)
        token?.let(launchChats::forget)
        tokenStore.clear()
        token = null
    }
}
