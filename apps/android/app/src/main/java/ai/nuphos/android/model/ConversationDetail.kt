// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.model

import ai.nuphos.android.data.Instants
import ai.nuphos.android.data.JsonValue
import kotlinx.serialization.Serializable
import java.time.Instant

/** A question still waiting on the conversation's owner. */
@Serializable
data class InputRequest(
    val id: String,
    val category: String? = null,
    val question: String = "",
    val options: List<String>? = null,
    /** ISO time it was asked. */
    val askedAt: String? = null,
    /** Markdown the agent wrote to decide from: context, findings, links, risks. */
    val body: String? = null,
    /** Transfer groups the agent attached to decide from, shown as file cards under the body. */
    val files: List<String>? = null,
    /** The plan an approval decides: answered with its Approve or Reject, never in words. */
    val planId: String? = null,
    /** An integration question's providers (any access answers it), or the exact credentials it names. */
    val providers: List<String>? = null,
    val credentials: List<CredentialRef>? = null,
    /** A secret only the user can type, in its masked card in the conversation that asked. */
    val secretName: String? = null,
    /** A web form's details asked together in that card, and the site they are entered on. */
    val fields: List<FormField>? = null,
    val site: String? = null,
    /** Mexerica: `vault` when its card saves the secret to the person's Vault (MEP-529). */
    val secretDestination: String? = null,
    /** Any number of [options] may be picked. */
    val multiSelect: Boolean? = null,
    /** Related questions answered together; [question] is their headline. */
    val questions: List<DecisionQuestion>? = null,
    /** ISO time its owner snoozed it until: out of their Inbox till then, still open where it was asked. */
    val snoozedUntil: String? = null,
    val desktop: ComputerDesktop? = null,
    /** Mexerica: the Mexerica Plugins card this question asks to draw (`mexerica/ChatConnectContract.kt`). */
    val mexericaConnect: JsonValue? = null,
    /** Mexerica: the settings card this question asks to draw (`mexerica/ChatSettingsContract.kt`). */
    val mexericaSettings: JsonValue? = null,
    /** Mexerica: whether the Bot can be asked to say it in other words, and what it said; absent from a server without it. */
    val explain: ai.nuphos.android.mexerica.questionexplain.QuestionExplanation? = null,
    /** Mexerica: which wording of the question this is, sent back with an answer (MEP-1782); absent from a server without it. */
    val revision: Int? = null,
) {
    /** Its owner set it aside until a time still to come. */
    fun snoozed(now: Instant): Boolean = Instants.parse(snoozedUntil)?.isAfter(now) == true
}

@Serializable
data class ComputerDesktop(val deviceId: String, val display: Int, val title: String)

/** One input of a card that asks for a web form's details: its file name and what the person reads. */
@Serializable
data class FormField(val name: String, val label: String)

/** One of the questions a several-question card answers together. */
@Serializable
data class DecisionQuestion(
    val question: String = "",
    val options: List<String>? = null,
    val multiSelect: Boolean? = null,
)

/** A credential an integration question names: `{provider: "personal", id: "github"}` is the member's own. */
@Serializable
data class CredentialRef(val provider: String, val id: String)

/** The Bot a chat with these faces is the 1:1 of: its one other member is an agent with a face. */
val List<ChatFace>.botFace: ChatFace? get() = singleOrNull()?.takeIf { it.agent?.avatar != null }

@Serializable
data class AgentConversationsPage(
    val conversations: List<AgentConversation> = emptyList(),
    val nextCursor: String? = null,
    val hasMore: Boolean = false,
    val parents: List<AgentConversation>? = null,
) {
    /** Authorized ancestors supplied by the server; pagination stays on conversations. */
    val rows: List<AgentConversation>
        get() = (conversations + parents.orEmpty()).distinctBy { it.sessionId }
}

@Serializable
data class AgentConversationDetail(
    @Serializable(with = ReadableChatMessagesSerializer::class)
    val messages: List<ChatMessage> = emptyList(),
    val messagesFirstIndex: Int? = null,
    val activeRun: ActiveRun? = null,
    val watching: Boolean? = null,
    val readOnly: Boolean? = null,
    val isOwner: Boolean? = null,
    val canManage: Boolean? = null,
    val canArchive: Boolean? = null,
    /** Whether Share is offered: never on a Bot or a Task an agent opened. Null from an older server. */
    val shareable: Boolean? = null,
    val canCancelRun: Boolean? = null,
    val canRespondToRun: Boolean? = null,
    val agentRuntime: String? = null,
    val runtimeId: String? = null,
    val runtimeLabel: String? = null,
    val runtimeState: JsonValue? = null,
    val transcriptUpdatedAt: String? = null,
    val activitySeq: JsonValue? = null,
    val readSeq: JsonValue? = null,
    /** Mexerica (MEP-1774): which "mark as unread" `readSeq` belongs to; a higher one may bring it down. */
    val readMarkVersion: JsonValue? = null,
    val unread: JsonValue? = null,
    val title: String? = null,
    @Serializable(with = InstantAsStringSerializerNullable::class)
    val archivedAt: Instant? = null,
    val credentialAccess: JsonValue? = null,
    /** A Task under a Bot: the conversation whose credentials, computers and permission mode it uses. */
    val credentialSource: JsonValue? = null,
    val timelineEvents: List<TimelineEvent> = emptyList(),
    /** Answered questions whose agent has not run the answer yet, with the line their row shows. */
    val waitingAnswers: List<WaitingAnswer> = emptyList(),
    val promptSuggestion: String? = null,
    val nextPrompt: ai.nuphos.android.mexerica.nextprompt.NextPromptCapability? = null,
    /** `channel` for a chat; such a session never runs an agent turn of its own. */
    val kind: String? = null,
    val messageCount: Int? = null,
    /** A chat's icon, as the list row carries it. */
    val faces: List<ChatFace> = emptyList(),
    /** A group chat's own photo, as the list row carries it. */
    val groupPhoto: String? = null,
    /** Started as a group chat: never a Bot's 1:1 chat, even with one Bot in it. */
    val group: Boolean? = null,
    val avatar: String? = null,
    /** The Bot whose questions the backend asks in this chat, for its owner, named chat or not. */
    val questionsBotId: String? = null,
    /** Mexerica (MEP-1551): the viewer may rewind it. Absent from an older server, which has no such action. */
    val canRewind: Boolean? = null,
    val rewinds: List<ai.nuphos.android.mexerica.rewind.ConversationRewind>? = null,
    /** Mexerica: what says whether the chat may stay on this device (`KeptChats`). */
    val reservedFromBots: Boolean? = null,
    val reservedMemberId: String? = null,
    val externalBotDirect: Boolean? = null,
    val externalBotPrivateRoom: Boolean? = null,
    val parentSessionId: String? = null,
    val botTopicOf: JsonValue? = null,
    val agentSessionIds: List<String>? = null,
    /** Mexerica: only on a read this device kept, when the server's had more than words. */
    val mexericaCut: Boolean = false,
) {
    val isChannel: Boolean get() = kind == "channel"

    /** The Bot this chat is the 1:1 of, as the list row's `botId` decides it. */
    val botId: String? get() = faces.takeIf { group != true }?.botFace?.id

    @Serializable
    data class WaitingAnswer(val requestId: String, val note: String)

    @Serializable
    data class TimelineEvent(
        @Serializable(with = InstantAsStringSerializer::class) val at: Instant,
        val text: String,
        val kind: String? = null,
        /** `agent_reply_failed` only: the Bot, and why it could not reply (MEP-430). */
        val agentId: String? = null,
        val reason: String? = null,
    )
    @Serializable
    data class ActiveRun(
        val streamId: String,
        val startedAt: String? = null,
    )
}
