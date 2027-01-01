// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.model

import ai.nuphos.android.R
import ai.nuphos.android.data.Instants
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.removed.RemovedPerson
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import kotlinx.serialization.builtins.nullable
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import java.time.Instant

object InstantAsStringSerializer : KSerializer<Instant> {
    override val descriptor = PrimitiveSerialDescriptor("Instant", PrimitiveKind.STRING)
    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())
    override fun deserialize(decoder: Decoder): Instant =
        Instants.parse(decoder.decodeString()) ?: Instant.EPOCH
}

object InstantAsStringSerializerNullable : KSerializer<Instant?> {
    private val delegate = String.serializer().nullable
    override val descriptor = delegate.descriptor
    override fun serialize(encoder: Encoder, value: Instant?) =
        delegate.serialize(encoder, value?.toString())
    override fun deserialize(decoder: Decoder): Instant? =
        Instants.parse(delegate.deserialize(decoder))
}

private val GroupPhotoShape = Regex("^[A-Za-z0-9+/]+={0,2}$")

/**
 * A group chat's photo as the backend sends it, the base64 of a small WebP (`groupPhotoSrc` on
 * Desktop): its bytes, or null for anything that is not such a photo.
 */
fun groupPhotoBytes(photo: String?): ByteArray? =
    photo?.takeIf { it.length <= 64_000 && GroupPhotoShape.matches(it) }
        ?.let { runCatching { java.util.Base64.getDecoder().decode(it) }.getOrNull() }

@Serializable
data class ConversationWorkspace(val path: String? = null)

@Serializable
data class AgentConversation(
    val sessionId: String,
    val teamId: String? = null,
    val title: String = "",
    val firstMessage: String = "",
    val messageCount: Int = 0,
    @Serializable(with = InstantAsStringSerializer::class)
    val createdAt: Instant = Instant.EPOCH,
    @Serializable(with = InstantAsStringSerializer::class)
    val lastActiveAt: Instant = Instant.EPOCH,
    @Serializable(with = InstantAsStringSerializerNullable::class)
    val archivedAt: Instant? = null,
    val owner: Owner? = null,
    val isOwner: Boolean? = null,
    val watching: Boolean? = null,
    val readOnly: Boolean? = null,
    val tokenUsage: TokenUsage? = null,
    val activitySource: ActivitySource? = null,
    val activeRun: JsonValue? = null,
    val runtimeState: JsonValue? = null,
    val activitySeq: JsonValue? = null,
    val readSeq: JsonValue? = null,
    /** Mexerica (MEP-1774): which "mark as unread" `readSeq` belongs to; a higher one may bring it down. */
    val readMarkVersion: JsonValue? = null,
    val unread: JsonValue? = null,
    val parentSessionId: String? = null,
    val canManage: Boolean? = null,
    /** The owner archives it for everyone; someone else in a Task, for themselves. */
    val canArchive: Boolean? = null,
    val agentRuntime: String? = null,
    val runtimeId: String? = null,
    val runtimeLabel: String? = null,
    /** `channel` for a chat where people and agents talk; null for an agent. */
    val kind: String? = null,
    /** Started as a group chat: never a Bot's 1:1 chat, even with one Bot in it. */
    val group: Boolean? = null,
    /** A chat's icon: up to two members other than the viewer, whoever spoke last first. */
    val faces: List<ChatFace>? = null,
    /** A group chat's own photo, base64 WebP, which its icon shows in place of the faces. */
    val groupPhoto: String? = null,
    /** A Bot's: whether it can reply now, as a chat's member list shows it. */
    val presence: BotPresence? = null,
    /** A Bot's face, e.g. `05-rembrandt`; null for a Task. */
    val avatar: String? = null,
    /** The person picked the face only for its looks, so it names no role. */
    val visualOnlyAvatar: Boolean? = null,
    /** The tint a Bot's face sits on, e.g. `sky`; null for none. */
    val avatarBackground: String? = null,
    /** A chat's newest post. Read through [lastPost], so a bad value only costs the preview. */
    val lastMessage: JsonValue? = null,
    /** Open `request_user_decision` questions, oldest first; list rows carry only the open ones. */
    val inputRequests: List<InputRequest>? = null,
    val botOnboarding: String? = null,
    /** A Bot's standing instructions, in full; its owner rewrites them in Bot details (#4084). */
    val instructions: String? = null,
    /** The folder a Task works in; Tasks group under it as projects, as on Desktop and iOS. */
    val workspace: ConversationWorkspace? = null,
    /** The team project a Task opened in, or a Bot was moved into (MEP-500). */
    val mexericaProjectId: String? = null,
    /** The role its owner wrote on Desktop, on the viewer's own Bot. Read through [writtenRole], so a bad value costs only itself. */
    val role: JsonValue? = null,
    val reservedFromBots: Boolean = false,
    /** Mexerica: what else says a chat may not stay on this device (`KeptChats`). */
    val reservedMemberId: String? = null,
    val externalBotDirect: Boolean? = null,
    val externalBotPrivateRoom: Boolean? = null,
    val botTopicOf: JsonValue? = null,
    val credentialSource: JsonValue? = null,
    val agentSessionIds: List<String>? = null,
) {
    @Transient
    val id: String get() = sessionId

    /** A project row on Tasks, which stands for a folder rather than a conversation. */
    val isProject: Boolean get() = sessionId.startsWith(ai.nuphos.android.session.ConversationNesting.PROJECT_PREFIX)

    val displayTitle: String
        get() = title.ifEmpty { firstMessage.ifEmpty { Words(R.string.convtext_untitled_task) } }

    val isArchived: Boolean get() = archivedAt != null

    val isChannel: Boolean get() = kind == "channel"

    /** The written role as one line, or null for none. */
    val writtenRole: String? get() = role?.stringValue?.replace(Regex("\\s*\\R\\s*"), " ")?.trim()?.takeIf { it.isNotEmpty() }

    /** An agent with a face: a Bot, talked to in its 1:1 chat. */
    val isBot: Boolean get() = avatar != null && !isChannel
    /**
     * The oldest open question waiting on the viewer, in the Inbox's order: when it was asked, then its id.
     * A question its owner snoozed until a time still to come waits on nobody till then,
     * and a Bot's own setup preferences don't count while it is being set up.
     */
    val waitingOn: InputRequest? get() = waitingOn(Instant.now())

    /** [waitingOn] at [now]: a snoozed question stays open where it was asked, but waits on nobody till its time. */
    fun waitingOn(now: Instant): InputRequest? {
        val onboarding = botOnboarding == "pending" || botOnboarding == "active"
        return inputRequests.orEmpty().filter { (!onboarding || it.category != "preference") && !it.snoozed(now) }
            .minWithOrNull(compareBy({ it.askedAt.orEmpty() }, { it.id }))
    }

    /** An open question waits on the viewer. */
    val isWaiting: Boolean get() = waitingOn != null

    /** [isWaiting] at [now]. */
    fun waiting(now: Instant): Boolean = waitingOn(now) != null

    /** The Bot this chat is the 1:1 of: its one other member is an agent with a face. */
    val botId: String? get() = faces?.takeIf { isChannel && group != true }?.botFace?.id

    /** The Bot of this 1:1 chat is in a turn that answers it: the chat's dots, which its row shows in place of [previewLine]. */
    fun botTyping(typingIn: (botId: String, chatId: String) -> Boolean): Boolean = botId?.let { typingIn(it, sessionId) } == true

    val lastPost: LastPost?
        get() = lastMessage?.get("text")?.stringValue?.let {
            LastPost(it, lastMessage["from"]?.stringValue, lastMessage["mine"]?.boolValue)
        }

    /**
     * The list's preview line; a post with only files says so. Only a chat with more than one other
     * member names who posted: in a 1:1 the row already is the sender.
     */
    val previewLine: String? get() = lastPost?.let { post ->
        val text = post.text.ifBlank { Words(R.string.convtext_attachment) }
        if (post.from != null && (faces?.size ?: 0) > 1) "${post.from}: $text" else text
    }

    data class LastPost(val text: String, val from: String?, val mine: Boolean? = null)

    @Serializable
    data class Owner(
        val id: String,
        val name: String? = null,
        val email: String? = null,
        val avatarURL: String? = null,
        val deactivated: Boolean? = null,
        /** A removed person (MEP-1272). */
        val removed: Boolean? = null,
    ) {
        val displayName: String
            get() = if (removed == true) RemovedPerson.label else name?.takeIf { it.isNotEmpty() } ?: email?.takeIf { it.isNotEmpty() } ?: Words(R.string.convtext_user)
    }

    @Serializable
    data class TokenUsage(val costUsd: Double? = null)

    @Serializable
    data class ActivitySource(
        val origin: String,
        val linkedSlackThread: Boolean? = null,
    )
}

/** A member a chat's icon shows: a person, or an agent by its session (`ChannelFace` on desktop). */
@Serializable
data class ChatFace(
    val id: String,
    val name: String,
    val avatarURL: String? = null,
    val agent: Agent? = null,
) {
    @Serializable
    data class Agent(val avatar: String? = null, val provider: String? = null, val avatarBackground: String? = null)
}

object PlanLink {
    data class Target(val teamId: String, val planId: String)

    fun target(url: String): Target? = runCatching { target(java.net.URI(url)) }.getOrNull()

    fun target(uri: java.net.URI): Target? {
        val host = uri.host?.lowercase()
        if (host != null) {
            val selfHosted = !ai.nuphos.android.data.BackendOrigin.isCloud()
            val own = java.net.URI(ai.nuphos.android.data.NuphosWeb.SITE_URL)
            if (selfHosted) {
                if (uri.scheme != own.scheme || uri.rawAuthority != own.rawAuthority) return null
            } else if (host != own.host) return null
        } else if (uri.scheme != null) {
            return null
        }
        val parts = uri.rawPath.orEmpty().trim('/').split('/')
        if (parts.size != 4 || parts[0] != "teams" || parts[2] != "plans") return null
        val teamId = parts[1]
        val planId = parts[3]
        if (!ai.nuphos.android.data.NuphosApi.isValidPathId(teamId) ||
            !ai.nuphos.android.data.NuphosApi.isValidPathId(planId)
        ) return null
        return Target(teamId, planId)
    }
}

/**
 * What the Bots page lists: every chat, and each Bot that has no 1:1 chat yet, newest first.
 * [bots] is the server's Bots listing, so a Bot far back in the history is listed too.
 */
fun botsList(channels: List<AgentConversation>, bots: List<AgentConversation>): List<AgentConversation> {
    val chatted = channels.mapNotNull { it.botId }.toSet()
    val unchatted = bots.filter { it.isBot && !it.isArchived && it.sessionId !in chatted }
    return (channels + unchatted).sortedByDescending { it.lastActiveAt }
}
