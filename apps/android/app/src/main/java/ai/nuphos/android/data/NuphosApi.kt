// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.data

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.ServerErrorText
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.AgentConversationsPage
import ai.nuphos.android.model.ChannelAgent
import ai.nuphos.android.model.ChannelAgentsEnvelope
import ai.nuphos.android.model.ConversationScope
import ai.nuphos.android.model.CredentialCatalog
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.model.TeamDirectoryEnvelope
import ai.nuphos.android.model.TeamDirectoryMember
import ai.nuphos.android.model.TeamMember
import ai.nuphos.android.model.TeamMembersEnvelope
import ai.nuphos.android.model.TeamsEnvelope
import ai.nuphos.android.model.Words
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.Locale
import java.util.concurrent.TimeUnit

object NuphosApi {
    val BASE_URL: String get() = BackendOrigin.current

    fun baseUrl(token: String): String = BackendOrigin.forToken(token)

    sealed class Failure : Exception() {
        data object Unauthorized : Failure() {
            private fun readResolve(): Any = Unauthorized
            override val message = "Your session has expired. Please sign in again."
        }

        data class Http(val code: Int, val serverMessage: String?, val errorCode: String? = null) : Failure() {
            // Translated by code/status (MEP-402); the server's text is the last resort.
            override val message = ServerErrorText.httpMessage(code, serverMessage, errorCode)
        }

        /** A connectivity failure: the Java exception would show the server's address. */
        data object Offline : Failure() { override val message = ServerErrorText.networkText(UnknownHostException()) }
        data object Unreachable : Failure() { override val message = ServerErrorText.networkText(ConnectException()) }
        data object TimedOut : Failure() { override val message = ServerErrorText.networkText(SocketTimeoutException()) }

        /** Two-factor authentication: the sign-in continues with this challenge and a code. */
        data class MfaRequired(val challenge: String) : Failure() {
            override val message = "Enter the code from your authenticator app."
        }

        data object InvalidResponse : Failure() {
            private fun readResolve(): Any = InvalidResponse
            // Read each time: this object outlives a change of language.
            override val message get() = Words(R.string.fixed_response_unreadable)
        }
    }

    suspend fun currentUser(token: String): NuphosUser =
        get("auth/me", token, timeoutSeconds = 10)

    suspend fun teams(token: String): List<Team> =
        get<TeamsEnvelope>("teams", token, timeoutSeconds = 60).teams

    /** `teams` is required here, so a reply without it fails instead of reading as no workspace. */
    @Serializable
    private data class RequiredTeamsEnvelope(val teams: List<Team>)

    /** `GET /teams` for the onboarding gate. As on iOS, a malformed reply throws, and the account goes Home. */
    suspend fun onboardingTeams(token: String, timeoutSeconds: Long): List<Team> =
        get<RequiredTeamsEnvelope>("teams", token, timeoutSeconds = timeoutSeconds).teams

    /** Onboarding and the invitation cards read the same pending pages. */
    suspend fun pendingInvitations(token: String, timeoutSeconds: Long = 20): Int =
        pendingInvitationPages { query ->
            get("invitations", token, query, timeoutSeconds = timeoutSeconds)
        }.size

    suspend fun teamMembers(token: String, teamId: String, includeRemoved: Boolean = true): List<TeamMember> {
        val query = if (includeRemoved) listOf("includeRemoved" to "true") else emptyList()
        return get<TeamMembersEnvelope>("teams/$teamId/members", token, query, timeoutSeconds = 20).members
    }

    /** The team's people with the Bots they may be reached through; a teammate's private Bot is not in it. */
    suspend fun teamDirectory(token: String, teamId: String): List<TeamDirectoryMember> =
        get<TeamDirectoryEnvelope>("agent/team-directory", token, listOf("teamId" to teamId, "guests" to "1"), timeoutSeconds = 20).members

    suspend fun conversations(
        token: String,
        teamId: String,
        cursor: String? = null,
        limit: Int = 30,
        scope: ConversationScope = ConversationScope.Mine,
        includeArchived: Boolean = false,
        channels: Boolean = false,
        bots: Boolean = false,
        pendingDecision: Boolean = false,
        includeOnboarding: Boolean = false,
        archived: Boolean = false,
    ): AgentConversationsPage {
        val query = conversationQuery(teamId, cursor, limit, scope, includeArchived, channels, bots, pendingDecision, includeOnboarding, archived)
        return get("agent/conversations", token, query, timeoutSeconds = 20)
    }

    fun conversationQuery(
        teamId: String,
        cursor: String? = null,
        limit: Int = 30,
        scope: ConversationScope = ConversationScope.Mine,
        includeArchived: Boolean = false,
        channels: Boolean = false,
        bots: Boolean = false,
        pendingDecision: Boolean = false,
        includeOnboarding: Boolean = false,
        archived: Boolean = false,
    ): List<Pair<String, String>> {
        return buildList {
            add("teamId" to teamId)
            add("limit" to limit.toString())
            // Same fixed order as iOS: most recent activity first. The Archived list reads only
            // archived conversations, the most recently archived first.
            add("sort" to if (archived) "archived" else "activity")
            add("scope" to scope.raw)
            if (cursor != null) add("cursor" to cursor)
            if (!includeArchived && !archived) add("archived" to "exclude")
            // Chats are their own listing: the server never mixes them with agents.
            if (channels) add("kind" to "channel")
            // Only Bots, wherever they fall in the history.
            if (bots) add("bots" to "true")
            // Only conversations with an open question, each with every parent above it.
            if (pendingDecision) add("pendingDecision" to "true")
            if (includeOnboarding) add("includeOnboarding" to "true")
        }
    }

    /** The agents brought into a chat. */
    suspend fun channelAgents(token: String, teamId: String, channelId: String, transport: OkHttpClient = Http.client): List<ChannelAgent> =
        get<ChannelAgentsEnvelope>("agent/conversations/${requirePathId(channelId)}/agents", token,
            listOf("teamId" to teamId), timeoutSeconds = 20, forbiddenIsUnauthorized = false, transport = transport).agents

    /** A file group posted in a chat, readable by anyone who can read the chat. */
    suspend fun channelAttachment(token: String, teamId: String, channelId: String, groupId: String,
                                  transport: OkHttpClient = Http.client): TransferDownloadGroup {
        require(groupId.matches(Regex("[A-Za-z0-9_-]{1,64}")))
        return get("agent/conversations/${requirePathId(channelId)}/attachments/$groupId", token,
            listOf("teamId" to teamId), timeoutSeconds = 20, forbiddenIsUnauthorized = false, transport = transport)
    }

    private val PATH_ID = Regex("[A-Za-z0-9_-]{1,128}")

    internal fun isValidPathId(id: String): Boolean = PATH_ID.matches(id)

    internal fun requirePathId(id: String): String {
        require(isValidPathId(id)) { "Invalid path id." }
        return id
    }

    /**
     * Refuses request paths with dot segments, encoded dots or slashes, backslashes, `?`, or `#`
     * before OkHttp builds the URL. Callers pass query parameters separately; assumes the backend
     * decodes each path segment at most once (`%25`-prefixed forms are not decoded twice).
     */
    internal fun isSafeRequestPath(path: String): Boolean =
        path.isNotEmpty() && path.split('/').all { segment ->
            val lower = segment.lowercase()
            lower != "." &&
                lower != ".." &&
                !lower.contains("%2e") &&
                !lower.contains("%2f") &&
                !lower.contains("%5c") &&
                segment.none { it == '\\' || it == '?' || it == '#' }
        }

    internal fun requireSafeRequestPath(path: String): String {
        require(isSafeRequestPath(path)) { "Invalid request path." }
        return path
    }

    /** `runtimeState = false` for a read that never shows the runtime: with it, a read is about 10x slower. */
    suspend fun conversationDetail(
        token: String,
        teamId: String,
        sessionId: String,
        tail: Int = 100,
        runtimeState: Boolean = true,
        extra: List<Pair<String, String>> = emptyList(),
    ): AgentConversationDetail = conversationDetail(Http.client, token, teamId, sessionId, tail, runtimeState, extra)

    internal suspend fun conversationDetail(
        client: OkHttpClient,
        token: String,
        teamId: String,
        sessionId: String,
        tail: Int = 100,
        runtimeState: Boolean = true,
        extra: List<Pair<String, String>> = emptyList(),
    ): AgentConversationDetail = get(
        "agent/conversations/$sessionId",
        token,
        listOf("teamId" to teamId, "tail" to tail.toString()) + (if (runtimeState) emptyList<Pair<String, String>>() else listOf("runtimeState" to "omit")) + extra,
        timeoutSeconds = 20,
        forbiddenIsUnauthorized = false,
        transport = client,
    )

    /** Same endpoint and team scope as iOS; a denial must not sign out the chat. */
    suspend fun sessionResources(token: String, teamId: String, sessionId: String): List<ai.nuphos.android.model.SessionResource> =
        get<ai.nuphos.android.model.SessionResourcesEnvelope>(
            "agent/conversations/$sessionId/resources", token, listOf("teamId" to teamId),
            timeoutSeconds = 12, forbiddenIsUnauthorized = false,
        ).resources

    suspend fun credentialOptions(token: String, teamId: String): CredentialCatalog {
        val json: JsonValue = get("agent/credential-options", token, listOf("teamId" to teamId), timeoutSeconds = 20)
        return CredentialCatalog(json["options"] ?: json, CredentialCatalog.NEW_CONVERSATION_PROVIDERS)
    }

    @Serializable
    private data class ErrorEnvelope(val error: Inner? = null) {
        @Serializable
        data class Inner(val message: String? = null, val code: String? = null)
    }

    private suspend inline fun <reified T> get(
        path: String,
        token: String,
        query: List<Pair<String, String>> = emptyList(),
        timeoutSeconds: Long,
        forbiddenIsUnauthorized: Boolean = true,
        transport: OkHttpClient = Http.client,
    ): T = withContext(Dispatchers.IO) {
        requireSafeRequestPath(path)
        val url = baseUrl(token).toHttpUrl().newBuilder().addPathSegments(path).apply {
            query.forEach { (k, v) -> addQueryParameter(k, v) }
        }.build()
        val client = transport.newBuilder()
            .callTimeout(timeoutSeconds, TimeUnit.SECONDS)
            .readTimeout(timeoutSeconds, TimeUnit.SECONDS)
            .build()
        val request = Request.Builder()
            .url(url)
            .get()
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .header("Accept-Language", OnboardingLanguage.code(Locale.getDefault()))
            .build()
        val executed = try {
            client.newCall(request).execute()
        } catch (e: SocketTimeoutException) {
            throw Failure.TimedOut
        } catch (e: UnknownHostException) {
            throw Failure.Offline
        } catch (e: ConnectException) {
            throw Failure.Unreachable
        } catch (e: java.io.IOException) {
            throw Failure.Unreachable
        }
        executed.use { response ->
            val body = response.body.string()
            when {
                response.isSuccessful -> runCatching {
                    Http.json.decodeFromString<T>(body)
                }.getOrElse { throw Failure.InvalidResponse }
                // A step-up refusal the user cancelled (StepUp.kt) is not a signed-out session.
                response.code == 401 || (response.code == 403 && forbiddenIsUnauthorized && !StepUp.needsCode(body)) ->
                    throw Failure.Unauthorized
                else -> {
                    val error = runCatching {
                        Http.json.decodeFromString<ErrorEnvelope>(body).error
                    }.getOrNull()
                    throw Failure.Http(response.code, error?.message, error?.code)
                }
            }
        }
    }
}
