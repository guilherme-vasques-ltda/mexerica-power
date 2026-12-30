// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import ai.nuphos.android.mexerica.offline.ResendReceipt
import ai.nuphos.android.mexerica.offline.refusedSteering
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import ai.nuphos.android.data.AttachmentTransfers
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.RuntimeApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.data.SseClient
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ComposerSubmission
import ai.nuphos.android.model.CredentialSelection
import ai.nuphos.android.model.PermissionMode
import ai.nuphos.android.model.Plan
import ai.nuphos.android.model.ReactionDrafts
import ai.nuphos.android.model.Reactor
import ai.nuphos.android.model.Words
import ai.nuphos.android.R
import ai.nuphos.android.mexerica.chatui.MexericaUiCatalog
import ai.nuphos.android.mexerica.nextprompt.NextPrompt
import ai.nuphos.android.mexerica.offline.KeptSend
import ai.nuphos.android.mexerica.offline.KeptState
import ai.nuphos.android.mexerica.offline.OfflineSends
import ai.nuphos.android.mexerica.nextprompt.NextPromptCapability
import ai.nuphos.android.mexerica.nextprompt.NextPromptOffer
import ai.nuphos.android.mexerica.nextprompt.updateNextPromptGeneration
import ai.nuphos.android.mexerica.turnpause.TurnPauses
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.time.Instant
import java.util.UUID
import kotlin.coroutines.coroutineContext
import kotlin.math.min
import kotlin.math.pow

class ChatSession(
    private val token: String,
    val teamId: String,
    val sessionId: String = UUID.randomUUID().toString().lowercase(),
    title: String = Words(R.string.chat_new_task),
    private val transfers: AttachmentTransfers = AttachmentTransfers(),
    private val readDetail: suspend (String, String, String) -> AgentConversationDetail = NuphosApi::conversationDetail,
    private val aiAllowed: () -> Boolean = AiAccess.bind(token),
    val creationRuntimeBinding: ai.nuphos.android.data.RuntimeBinding? = null,
    private val moveRuntime: suspend (String, String, String, ai.nuphos.android.data.AgentRuntime) -> ai.nuphos.android.data.RuntimeBinding = ai.nuphos.android.data.ConversationRuntimeApi::move,
    private val steerRuntime: suspend (String, String, String, String) -> String = RuntimeApi::steer,
    private val readBypass: suspend (String, String) -> Boolean = AgentChatApi::bypass,
    private val readEvents: (okhttp3.Request) -> kotlinx.coroutines.flow.Flow<ai.nuphos.android.data.SseEvent> = { SseClient.events(it) },
    private val kept: LaunchChats? = null,
    private val writeTranscript: suspend (String, String, String, String, List<ChatMessage>, Int?) -> String? = AgentChatApi::putTranscript,
    private val readEarlier: suspend (String, String, String, Int, Int) -> ai.nuphos.android.mexerica.messagesearch.MessagePage = { token, team, id, before, limit ->
        ai.nuphos.android.mexerica.messagesearch.MessageSearchApi(token, team).earlier(id, before, limit)
    },
    private val answerPlanStatus: suspend (String, String, ai.nuphos.android.mexerica.planstatus.PlanStatusRequest, ai.nuphos.android.mexerica.planstatus.PlanStatusAnswer) -> Unit =
        ai.nuphos.android.mexerica.planstatus.PlanStatusApi(token)::decide,
    private val sendRewind: suspend (String, String, ai.nuphos.android.mexerica.rewind.RewindChange) -> Unit =
        ai.nuphos.android.mexerica.rewind.RewindApi(token)::send,
) {
    private val localSenders = ai.nuphos.android.model.LocalMessageSenders()
    private var localSenderKey: String? = null
    private var currentLocalSender: () -> ai.nuphos.android.model.MessageAttribution? = { null }
    internal fun bindLocalSender(key: String?, current: () -> ai.nuphos.android.model.MessageAttribution?) {
        localSenders.bind(key)
        localSenderKey = key
        currentLocalSender = current
    }
    internal fun localSender(id: String): ai.nuphos.android.model.MessageAttribution? =
        if (hasAiAccess && currentLocalSender() != null) localSenders.sender(id, localSenderKey) else null

    private var suggestedPrompt by mutableStateOf<String?>(null)
    var nextPrompt by mutableStateOf<NextPromptCapability?>(null)
        private set
    private var dismissedNextPrompt by mutableStateOf<NextPromptOffer?>(null)
    private var nextPromptChangedAt = 0.0
    val nextPromptOffer: NextPromptOffer? get() = NextPrompt.offer(
        "$teamId:$sessionId", messages.lastOrNull()?.id, promptSuggestion, nextPrompt, dismissedNextPrompt,
    )
    fun dismissNextPrompt(expected: NextPromptOffer): Boolean {
        if (nextPromptOffer != expected) return false
        dismissedNextPrompt = expected
        return true
    }
    suspend fun setNextPromptGeneration(enabled: Boolean): Boolean {
        if (!updateNextPromptGeneration(token, teamId, sessionId, nextPrompt, enabled)) return false
        nextPromptChangedAt = RuntimeObservation.now()
        nextPrompt = nextPrompt?.copy(generationEnabled = enabled, suggestionId = null)
        suggestedPrompt = null
        return true
    }
    val promptSuggestion: String? get() = suggestedPrompt?.takeIf {
        hasAiAccess && loaded && loadError == null && !readOnly && !isArchived && !isBot &&
            !isStreaming && !hasActiveRun && !steeringPending && !submissionPending && canSubmit &&
            runtimeObservation?.let { !it.fresh(RuntimeObservation.now()) || it.phase in setOf("idle", "dormant", "cancelled") } != false &&
            retrySubmission == null &&
            rejectedSubmission == null && uploadDraft == null && !uploadBusy
    }
    private var initialModelPick: Map<String, String>? = null
    fun presetModelSettings(pick: Map<String, String>) { initialModelPick = pick.takeIf { it.isNotEmpty() } }
    /** The team project a new task opens in (MEP-500), sent with its first message only. */
    var initialProjectId: String? = null
    private var modelScopeActive = false
    private var modelViewCurrent: () -> Boolean = { false }
    private var modelScopeRevision = 0L
    // What an earlier launch still held, as iOS `ChatSession.pendingModelSettings` (#5613).
    private var pausedModelPending: Map<String, String> = kept?.read(token, "$sessionId.model")
        ?.let { runCatching { ai.nuphos.android.data.Http.json.decodeFromString(HELD_PICK, it) }.getOrNull() }
        .orEmpty()
    private fun keepHeld(pick: Map<String, String>) {
        if (pick.isEmpty()) kept?.remove(token, "$sessionId.model")
        else kept?.write(token, "$sessionId.model", ai.nuphos.android.data.Http.json.encodeToString(HELD_PICK, pick))
    }
    private var modelRuntimeKey: Pair<String?, String?>? = null
    var modelSettings by mutableStateOf<ModelSettingsStore?>(null)
        private set
    /** Screen ownership invalidates late requests on session/workspace navigation. */
    fun activateModelSettings(active: Boolean, isCurrent: () -> Boolean = { true }) {
        if (active == modelScopeActive && (!active || modelViewCurrent())) return
        modelScopeActive = active
        modelViewCurrent = if (active) isCurrent else ({ false })
        resetModelSettings(preservePending = true)
    }
    private fun resetModelSettings(preservePending: Boolean = false) {
        if (preservePending) modelSettings?.let { pausedModelPending = it.pending.toMap() }
        else { pausedModelPending = emptyMap(); keepHeld(emptyMap()) }
        modelScopeRevision++
        modelSettings?.invalidate()
        modelSettings = null
        if (!modelScopeActive || !modelViewCurrent() || !hasAiAccess || !(serverMetadataObserved || listRowObserved) || !isNative) return
        val revision = modelScopeRevision
        modelSettings = ModelSettingsStore(
            isCurrent = { modelScopeActive && modelViewCurrent() && revision == modelScopeRevision && hasAiAccess },
            writable = { loaded && loadError == null && isOwner && !readOnly && !movingAgent },
            streaming = { isStreaming || runtimeObservation?.let { it.fresh(RuntimeObservation.now()) && it.phase !in setOf("idle", "dormant", "cancelled") } == true || submissionPending },
            read = { ai.nuphos.android.data.ModelSettingsApi.read(token, teamId, sessionId) },
            write = { id, value -> ai.nuphos.android.data.ModelSettingsApi.write(token, teamId, sessionId, id, value) },
            held = ::keepHeld,
        ).also { it.restorePending(pausedModelPending) }
        pausedModelPending = emptyMap()
    }
    val linkedResources = SessionResourcesStore { NuphosApi.sessionResources(token, teamId, sessionId) }
    suspend fun refreshResources() = linkedResources.refresh { hasAiAccess && loaded && loadError == null }
    val canReadAttachments get() = hasAiAccess
    var downloads by mutableStateOf<List<ai.nuphos.android.data.TransferDownloadGroup>>(emptyList())
        private set
    var timelineEvents by mutableStateOf<List<AgentConversationDetail.TimelineEvent>>(emptyList())
        private set
    /** What each answered question still waits for, by request id, already phrased by the backend. */
    var waitingAnswers by mutableStateOf<Map<String, String>>(emptyMap())
        private set
    val canReadDownloads get() = hasAiAccess && loaded && loadError == null
    suspend fun refreshDownloads() {
        if (!canReadDownloads) { downloads = emptyList(); return }
        val generation = detailLoadGeneration
        try {
            val result = ai.nuphos.android.data.TransferDownloads.list(token, teamId, sessionId)
            if (canReadDownloads && generation == detailLoadGeneration) downloads = result
        } catch (error: CancellationException) { throw error }
        // A failed read keeps the last list, as iOS does. The next pull or poll reads again.
        catch (_: Exception) {}
    }

    suspend fun transferGroup(groupId: String): ai.nuphos.android.data.TransferDownloadGroup {
        check(hasAiAccess) { Words(R.string.convtext_attachment_access_unavailable) }
        val group = ai.nuphos.android.data.TransferDownloads.group(token, teamId, groupId)
        check(hasAiAccess) { Words(R.string.convtext_attachment_access_unavailable) }
        group.readyFiles(groupId)
        return group
    }

    var runtimeDeviceLabel by mutableStateOf(creationRuntimeBinding?.displayLabel?.takeIf { it.isNotBlank() })
        private set
    var runtimeId by mutableStateOf(creationRuntimeBinding?.runtimeId)
        private set
    private var serverMetadataObserved = false
    val outgoingCreationBinding get() = creationRuntimeBinding.takeUnless { serverMetadataObserved }
    internal val mexericaServerKnown get() = serverMetadataObserved
    internal fun mexericaShowError(e: Exception) = showError(e)
    var title by mutableStateOf(title)
        private set
    internal fun applyConfirmedTitle(value: String) { title = value }
    var messages by mutableStateOf(listOf<ChatMessage>())
        private set
    data class ReadTranscript(val generation: Long, val seq: Long, val messages: List<ChatMessage>, val markVersion: Long = 0)
    var readTranscript by mutableStateOf<ReadTranscript?>(null)
        private set
    private var recallRows by mutableStateOf(setOf<ChatRow.MemoryRecall>())
    fun canShowRecall(row: ChatRow.MemoryRecall) = hasAiAccess && loaded && loadError == null && row in recallRows
    private var readGeneration = 0L
    private var detailLoadGeneration = 0L
    val readAllowed get() = hasAiAccess && loaded && loadError == null
    private fun recordReadTranscript(detail: AgentConversationDetail) {
        recallRows = if (messages == detail.messages) ChatRow.rows(detail.messages)
            .filterIsInstance<ChatRow.MemoryRecall>().toSet() else emptySet()
        val seq = HistoryStatus.sequence(detail.activitySeq)
        if (detail.isOwner != true || seq == null || ((detail.messagesFirstIndex ?: 0) != 0 && detail.activeRun != null) || messages != detail.messages) { readTranscript = null; return }
        if (readTranscript?.seq != seq || readTranscript?.messages != messages)
            readTranscript = ReadTranscript(++readGeneration, seq, messages)
        readTranscript = readTranscript?.copy(markVersion = HistoryStatus.sequence(detail.readMarkVersion) ?: 0)
    }
    var baseIndex by mutableStateOf(0)
        private set
    /** Mexerica (MEP-1743): older messages read to open a message a search found; shown, never written back. */
    val earlier = ai.nuphos.android.mexerica.messagesearch.EarlierTranscript { before, limit -> readEarlier(token, teamId, sessionId, before, limit) }
    val shownMessages: List<ChatMessage> get() = earlier.kept.shown(messages, baseIndex)
    val hasEarlierMessages: Boolean get() = if (earlier.kept.reaches(baseIndex)) earlier.kept.first > 0 else baseIndex > 0
    suspend fun reach(target: ai.nuphos.android.mexerica.messagesearch.MessageTarget) = earlier.reach(target, { messages }, { baseIndex })
    /** Mexerica (MEP-1851): "Rewind to here" and Undo. */
    val rewinder = ai.nuphos.android.mexerica.rewind.Rewinder(
        chat = false,
        lastMessageId = { messages.lastOrNull()?.id },
        working = { isStreaming || runtimeTurnActive || submissionPending },
        send = { sendRewind(teamId, sessionId, it) },
        reread = ::reloadFromServer,
    )
    /** The conversation was rewound or brought back since these messages were read: the server's replace them, even when they are fewer. */
    private var rewound = false
    var isStreaming by mutableStateOf(false)
        private set
    var phaseLabel by mutableStateOf<String?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var queued by mutableStateOf(listOf<String>())
        private set
    var readOnly by mutableStateOf(false)
        private set
    var loaded by mutableStateOf(false)
        private set
    var loadError by mutableStateOf<String?>(null)
        private set
    var stoppedByUser by mutableStateOf(false)
        private set
    var turnStartedAt by mutableStateOf<Instant?>(null)
        private set
    var scrollToLatestRevision by mutableStateOf(0)
        private set
    var permissionMode by mutableStateOf(PermissionMode.Auto)
        private set
    /** Mexerica (MEP-1429): asks again, right before a first turn in Full Access nobody picked, which mode it starts in. */
    var confirmFirstMode: (suspend () -> PermissionMode)? = null
    private var confirmingFirstMode by mutableStateOf(false)
    var credentialAccess by mutableStateOf<CredentialSelection?>(null)
    /** A Task under a Bot: its credentials, computers and permission mode are the Bot's. */
    var followsBot by mutableStateOf(false)
        private set

    var isArchived by mutableStateOf(false)
        private set
    var isOwner by mutableStateOf(true)
        private set
    var canCancelRun by mutableStateOf(false)
        private set
    var canRespondToRun by mutableStateOf(false)
        private set
    var agentRuntime by mutableStateOf<String?>(null)
        private set
    var runtimeObservation by mutableStateOf<RuntimeObservation?>(null)
        private set
    var cancelRequested by mutableStateOf(false)
        private set
    private var observationClock by mutableStateOf(RuntimeObservation.now())
    private var submissionPending by mutableStateOf(false)
    /** Nothing in flight: a store may let it go without losing a reply or a send. */
    val idle: Boolean get() = !isStreaming && !submissionPending && queued.isEmpty()
    private var replySubmissionPending = false
    private var repliedWaitKey: String? = null
    private var savingSteering by mutableStateOf(false)
    private var steeringPending by mutableStateOf(false)
    private data class PendingSteering(val text: String, val assistantId: String?, val existingIds: Set<String>)
    private var steeringHold by mutableStateOf<PendingSteering?>(null)
    private val steeringUnconfirmed get() = steeringHold != null
    /** A runtime's refusal of the turn, with the error it was shown as; any later error retires it. */
    private var blockedError by mutableStateOf<Pair<String, AgentChatApi.Conflict.RuntimeBlocked>?>(null)
    /** The runtime refusal [error] shows: the conversation offers Switch runtime, and an ask when it is signed out. */
    val runtimeBlock: AgentChatApi.Conflict.RuntimeBlocked? get() = blockedError?.takeIf { it.first == error }?.second
    private fun showError(e: Exception, fallback: String? = null) {
        // A connectivity failure's own text carries the server address (MEP-402).
        val message = ai.nuphos.android.mexerica.ServerErrorText.textFor(e) ?: e.message ?: fallback
        error = message
        blockedError = (e as? AgentChatApi.Conflict.RuntimeBlocked)?.let { conflict -> message?.let { it to conflict } }
    }
    var rejectedSubmission by mutableStateOf<ComposerSubmission?>(null)
        private set
    private var pendingSubmission: ComposerSubmission? = null
    private var pendingUserMessage: ChatMessage? = null
    private var retryUserMessage: ChatMessage? = null
    private var submissionStreamId: String? = null
    private var retrySubmission: ComposerSubmission? = null
    private var submissionAccepted by mutableStateOf(false)
    var runtimeRecoveryRequired by mutableStateOf(false)
        private set
    /** Counts sends the server queued. */
    var queuedSends by mutableStateOf(0)
        private set
    var steeringRetryRequired by mutableStateOf(false)
        private set
    private val streamCursors = mutableMapOf<String, Int>()
    private val streamAssistantIds = mutableMapOf<String, String>()
    private var serverOwnedTranscript = false
    private var transportGeneration = 0
    private var nativeAdmissionObserved by mutableStateOf(false)
    val isNative get() = agentRuntime != "nuphos" && (agentRuntime != null || nativeAdmissionObserved)
    private var consentDisposed = false
    private val hasAiAccess get() = !consentDisposed && aiAllowed()
    private val permissions get() = SessionPermissions(loaded, loadError, readOnly || !hasAiAccess, isOwner, canCancelRun, canRespondToRun)
    private var manages by mutableStateOf(false)
    private var archives by mutableStateOf(false)
    private var hasActiveRun by mutableStateOf(false)
    var movingAgent by mutableStateOf(false)
        private set
    private var watchRevision = 0L
    var watching: Boolean? by mutableStateOf(null)
        private set
    val canWatch get() = hasAiAccess && loaded && loadError == null && watching != null
    /** A write succeeded: show its result, and let no read from before it land. */
    fun applyWatching(value: Boolean) {
        watchRevision++
        watching = value
    }
    /** Another conversation's write may cascade here: keep what's shown until a newer read says otherwise. */
    fun watchingChangedElsewhere() { watchRevision++ }
    suspend fun refreshWatching() {
        val revision = watchRevision
        val detail = readDetail(token, teamId, sessionId)
        if (hasAiAccess && revision == watchRevision) watching = detail.watching
    }
    val canManage get() = permissions.writable && (if (serverMetadataObserved) manages else isOwner)
    /** The owner archives it for everyone; someone else in a Task, for themselves. */
    val canArchive get() = permissions.writable && (if (serverMetadataObserved) archives else isOwner)
    val canOpenDesktop get() = canManage && isOwner && runtimeObservation?.snapshot?.let { snapshot ->
        snapshot["canOpenDesktop"]?.boolValue == true || snapshot["tools"]?.arrayValue?.any { it["kind"]?.stringValue == "desktop" } == true
    } == true
    fun sharingState() = SharingState(ai.nuphos.android.data.SessionSharingApi(token, teamId, sessionId)) {
        canManage && isOwner
    }

    /** A running turn does not block a move: the server stops it as Stop does (#4619). */
    val canMoveAgent get() = canManage && serverMetadataObserved &&
        !movingAgent && !submissionPending && !uploadBusy && !runtimeRecoveryRequired && !steeringUnconfirmed

    suspend fun moveAgent(target: ai.nuphos.android.data.AgentRuntime) {
        check(canMoveAgent) { Words(R.string.convtext_move_wait) }
        require(target.selectable && isOwner) { Words(R.string.convtext_move_choose_runtime) }
        if (target.id == runtimeId) return
        movingAgent = true
        transportGeneration++
        detailLoadGeneration++
        try {
            val moved = moveRuntime(token, teamId, sessionId, target)
            if (!hasAiAccess) return
            modelSettings?.invalidate()
            runtimeId = moved.runtimeId
            runtimeDeviceLabel = moved.displayLabel
            agentRuntime = moved.agentRuntime
            runtimeObservation = null
            serverMetadataObserved = true
            modelRuntimeKey = runtimeId to agentRuntime
            resetModelSettings()
        } finally {
            transportGeneration++
            movingAgent = false
        }
        reloadFromServer()
    }
    val canReply get() = permissions.reply && (!isNative || runtimeObservation?.allows("reply", RuntimeObservation.now()) == true) && !submissionPending
    internal val mexericaQueue = ai.nuphos.android.mexerica.MexericaQueue(token, teamId, sessionId)
    internal val turnPauses = TurnPauses(token, teamId, sessionId)
    private val runtimeSteers get() = !steeringUnconfirmed && permissions.reply && isNative && runtimeObservation?.allows("reply", RuntimeObservation.now()) != true && runtimeObservation?.allows("steer", RuntimeObservation.now()) == true
    val canEnqueueSteering get() = !mexericaQueue.queueFirst && runtimeSteers
    private val queuesBehindOwnTurn get() = isNative && mexericaQueue.queueFirst && submissionPending && submissionAccepted && pendingSubmission != null
    val canSteer get() = runtimeSteers && !steeringPending && !savingSteering
    // Missing runtime observations may still queue; the server owns admission, as on iOS/Desktop.
    val sendQueues get() = isNative && !canReply && !canEnqueueSteering && runtimeObservation?.allows("send", RuntimeObservation.now()) != true && (runtimeObservation?.mayAcceptLater ?: true)
    private var queueCurrent: () -> Boolean = { false }
    internal val serverQueue = ServerQueueStore(
        current = { queueCurrent() && hasAiAccess && loaded && loadError == null && isNative },
        writable = { permissions.writable && !movingAgent && !isArchived },
        canSteer = { canSteer },
        read = { mexericaQueue.read() },
        remove = { AgentChatApi.unqueue(token, teamId, sessionId, it) },
        steer = { RuntimeApi.steerQueued(token, teamId, sessionId, it.text, it.id); reloadFromServer() },
    )
    /** What in the transcript can move the queue: a message that comes or goes, or one steered into the reply. Not each word of a reply. */
    internal val queueMarks: List<Any> get() = if (!isStreaming) messages else messages.map { message ->
        message.id to message.parts.count { it is ChatPart.Data && it.name == "steering" }
    }
    internal fun activateQueue(current: () -> Boolean) { serverQueue.invalidate(); queueCurrent = current }
    internal fun deactivateQueue() { queueCurrent = { false }; serverQueue.invalidate() }
    /** A message the server rejected waits for Retry or Edit first, as on iOS: sending something else would lose it. */
    val canSubmit get() = !savingSteering && rejectedSubmission == null && (canSubmitNow || keepsSends)
    internal val offline = OfflineSends.chat(token, teamId, sessionId)
    /** The chat shows what an earlier launch kept, and the connection failed when it was read again. */
    private var readLost by mutableStateOf(false)
    private var cut = false
    /** Mexerica: on screen are only the words this device kept, and the server could not be read. */
    val showsOnlyWords get() = fromDevice && readLost && cut
    /** A message sent now stays on this device and goes by itself later (MEP-725). */
    private val keepsSends get() = offline?.keeps(readLost) == true && permissions.writable && !isArchived && !isChannel && !movingAgent &&
        uploadDraft == null && (!submissionPending || submissionAccepted)
    private val canSubmitNow get() = !fromDevice && serverQueue.busy.isEmpty() && !movingAgent && !runtimeRecoveryRequired && (!isNative || !steeringUnconfirmed) && permissions.writable && !uploadBusy && (!submissionPending || canEnqueueSteering || queuesBehindOwnTurn) && (!isNative || canReply || canEnqueueSteering || runtimeObservation?.allows("send", RuntimeObservation.now()) == true || (runtimeObservation?.mayAcceptLater ?: true))
    val canCancel get() = confirmingFirstMode || permissions.cancel && !cancelRequested && (if (isNative) runtimeObservation?.allows("cancel", RuntimeObservation.now()) == true else isStreaming)
    val runtimeLabel get() = if (isNative) {
        val observation = runtimeObservation
        if (observation == null) Words(R.string.convtext_runtime_status_unavailable) else observation.status(observationClock)
    } else null

    /** The runtime says a turn is running, whether or not this device started it. */
    val runtimeTurnActive get() = isNative && runtimeObservation?.let {
        it.fresh(observationClock) && it.snapshot["state"]?.stringValue == "active"
    } == true

    val isNew: Boolean get() = messages.isEmpty() && loaded

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var streamJob: Job? = null
    private var currentStreamId: String? = null
    private var transcriptSyncJob: Job? = null
    private var lastSyncedSignature = 0
    private var autoResumeAttempts = 0
    private var transcriptFullResend = false
    private var transcriptRebasedTo: Int? = null
    /**
     * A run we aborted, or one whose stream ended or is gone. The conversation can go on naming
     * it as active; neither the idle poll nor a reload attaches to it again, or each attach would
     * end the same way (#5266). A connection that failed says nothing about the run, so it stays followable.
     */
    private var endedStreamId: String? = null

    fun updatePermissionMode(mode: PermissionMode) {
        if (!canManage) return
        if (isNew) confirmFirstMode = null
        val previous = permissionMode
        permissionMode = mode
        if (isNew || previous == mode) return
        scope.launch {
            try {
                if (!hasAiAccess) return@launch
                AgentChatApi.setBypass(token, sessionId, mode == PermissionMode.Bypass)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                permissionMode = previous
                showError(e)
            }
        }
    }

    /** The picker's selection: sent with the next message and, in an existing conversation of the owner's, saved now. */
    fun updateCredentials(selection: CredentialSelection) {
        if (!canManage) return
        credentialAccess = selection
        if (isNew || !isOwner) return
        val previous = credentialSave
        credentialSave = scope.launch {
            previous?.join()
            try {
                if (!hasAiAccess) return@launch
                AgentChatApi.updateCredentials(token, teamId, sessionId, selection.json)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                showError(e)
            }
        }
    }

    private var credentialSave: kotlinx.coroutines.Job? = null

    fun presetPermissionMode(mode: PermissionMode) {
        permissionMode = mode
    }

    var draftAccessInvalidated by mutableStateOf(false)
        private set

    /**
     * On screen is the read an earlier launch kept, until `load()` reads the chat again. Nothing can be
     * sent until then, so the kept read is never written back over what the server holds.
     */
    var fromDevice by mutableStateOf(false)
        private set
    /** Not read yet in this launch: opening the chat reads it, even one already showing a kept read. */
    val needsLoad get() = !loaded || fromDevice

    suspend fun load() {
        if (!hasAiAccess) return
        recallRows = emptySet()
        readTranscript = null
        readGeneration++
        val detailGeneration = ++detailLoadGeneration
        try {
            val observedAt = RuntimeObservation.now()
            val watchReadRevision = watchRevision
            val detail = readDetail(token, teamId, sessionId)
            if (!hasAiAccess || detailGeneration != detailLoadGeneration) return
            fromDevice = false
            readLost = false
            keep(detail)
            refreshMetadata(detail, observedAt, watchReadRevision)
            var msgs = detail.messages
            rewound = false
            baseIndex = detail.messagesFirstIndex ?: 0
            isArchived = detail.archivedAt != null
            readOnly = detail.readOnly ?: false
            draftAccessInvalidated = readOnly || isArchived
            detail.title?.takeIf { it.isNotEmpty() }?.let { title = it }
            if (detail.isChannel) markChannel()
            // Nothing stored is still stored: every kind shows, and a save sends back only what changed.
            credentialAccess = CredentialSelection(detail.credentialAccess ?: JsonValue.Obj(emptyMap()))
            followsBot = detail.credentialSource != null
            val run = detail.activeRun?.takeIf { it.streamId != endedStreamId }
            if (run != null) {
                val lastUser = msgs.indexOfLast { it.role == ChatMessage.Role.User }
                if (!isNative && lastUser >= 0) msgs = msgs.take(lastUser + 1)
                messages = msgs
                loaded = true
                startTurn(TurnOptions(streamId = run.streamId, explicitResume = true, resumeFrom = 0))
            } else {
                messages = msgs
                loaded = true
            }
            loadError = null
            recordReadTranscript(detail)
            lastSyncedSignature = signature()
            runCatching { readBypass(token, sessionId) }.getOrNull()?.let {
                if (hasAiAccess) permissionMode = if (it) PermissionMode.Bypass else PermissionMode.Auto
            }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            if (!hasAiAccess || detailGeneration != detailLoadGeneration) return
            if (fromDevice && connectionLost(e)) { readLost = true; return }
            val refused = e is NuphosApi.Failure.Http && e.code in setOf(403, 404)
            if (refused) {
                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { kept?.forgetChat(token, sessionId) }
                // On screen is only what this device kept of a chat the server refuses.
                if (fromDevice) { fromDevice = false; messages = emptyList(); lastSyncedSignature = signature() }
            }
            draftAccessInvalidated = e is NuphosApi.Failure.Unauthorized || refused
            // Nothing of it is kept here (Mexerica): the idle poll opens it once the connection is back.
            readLost = !fromDevice && connectionLost(e)
            loadError = if (readLost) Words(R.string.mexerica_kept_needs_connection) else e.message
            loaded = true
        }
    }

    /** What a read showed, for the next launch to open on; written off the main thread. */
    private suspend fun keep(detail: AgentConversationDetail) {
        val cache = kept ?: return
        runCatching { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { cache.keep(token, sessionId, detail) } }
            .exceptionOrNull()?.let { if (it is CancellationException) throw it }
    }

    /**
     * Opens on the read an earlier launch kept, as a messaging app does; `load()` reads it again.
     * Only what the read showed: nothing it said about a run, a runtime or a question still holds.
     */
    private fun openOnKept() {
        if (!hasAiAccess) return
        val detail = kept?.detail(token, sessionId) ?: return
        isBot = detail.avatar != null && !detail.isChannel
        shareable = detail.shareable ?: !isBot
        isArchived = detail.archivedAt != null
        readOnly = detail.readOnly ?: false
        isOwner = detail.isOwner ?: false
        manages = detail.canManage ?: isOwner
        archives = detail.canArchive ?: manages
        agentRuntime = detail.agentRuntime
        runtimeId = detail.runtimeId
        runtimeDeviceLabel = detail.runtimeLabel?.takeIf { it.isNotBlank() }
        timelineEvents = detail.timelineEvents
        detail.title?.takeIf { it.isNotEmpty() }?.let { title = it }
        if (detail.isChannel) markChannel()
        credentialAccess = CredentialSelection(detail.credentialAccess ?: JsonValue.Obj(emptyMap()))
        followsBot = detail.credentialSource != null
        rewinder.follow(detail)
        baseIndex = detail.messagesFirstIndex ?: 0
        messages = detail.messages
        loaded = true
        fromDevice = true
        cut = detail.mexericaCut
        // What the server sent is never written back to it.
        lastSyncedSignature = signature()
    }

    var uploadDraft by mutableStateOf<ComposerSubmission?>(null)
        private set
    var uploadProgress by mutableStateOf<AttachmentTransfers.Progress?>(null)
        private set
    var uploadError by mutableStateOf<String?>(null)
        private set
    var uploadBusy by mutableStateOf(false)
        private set
    private var retainedTransfer: AttachmentTransfers.Pending? = null
    private var uploadJob: Job? = null
    private var uploadGeneration = 0
    private var preparedTransfer: AttachmentTransfers.Pending? = null

    fun send(text: String) = send(ComposerSubmission(text))

    fun failedTurn(userId: String?): ChatRow.FailedTurn? =
        if (isStreaming || hasActiveRun || runtimeTurnActive || submissionPending || !canSubmit) null
        else ChatRow.failedTurn(messages, userId, foreignChat = !isOwner)

    fun retryFailedTurn(userId: String?) {
        val prompt = failedTurn(userId)?.prompt ?: return
        send(prompt)
    }

    /**
     * The secure input card's answer, as on the desktop and iOS: the value goes
     * straight to a file on the agent's runtime, and the reply names only the
     * file's path. The value is never kept, logged or put in the transcript.
     */
    suspend fun provideSecret(value: String, part: ChatPart.Tool) = provideSecrets(listOf(value), part)

    /** A card with several fields saves one file each, in order, and names them all in one reply. */
    suspend fun provideSecrets(values: List<String>, part: ChatPart.Tool) {
        val request = part.secretRequest ?: return
        val names = request.fields?.map { it.name } ?: listOf(request.name)
        if (values.size != names.size) return
        val saved = names.zip(values).map { (name, value) -> name to AgentChatApi.saveSecret(token, teamId, sessionId, name, value) }
        runCatching { AgentChatApi.resolveDecision(token, teamId, sessionId, part.decisionRequestId) }
        send(
            if (request.fields == null) ChatPart.Tool.SecretRequest.savedReply(request.name) + saved.first().second
            else ChatPart.Tool.SecretRequest.fieldsSavedReply(request.name, saved),
        )
    }

    /** The first reply after the message that asked, if anyone replied yet. */
    fun reply(after: String): String? {
        val i = messages.indexOfLast { it.id == after }
        if (i < 0) return null
        val reply = messages.drop(i + 1).firstOrNull { it.role == ChatMessage.Role.User } ?: return null
        return reply.parts.filterIsInstance<ChatPart.Text>().joinToString("") { it.text }
    }
    /** A chat posts through its own route; this session never sends to `/agent/chat` for it. */
    private var isChannel by mutableStateOf(false)
    var isBot by mutableStateOf(false)
        private set
    /** The conversation is known to exist from its list row, though its own read has not landed. */
    private var listRowObserved = false
    /** What the list already knows about this conversation, so it can say what it runs before its
     *  own read lands, and if that read fails. That read replaces all of it. */
    fun seedFromListRow(row: AgentConversation) {
        if (serverMetadataObserved || row.sessionId != sessionId) return
        listRowObserved = true
        agentRuntime = row.agentRuntime
        runtimeDeviceLabel = row.runtimeLabel?.takeIf { it.isNotBlank() }
        isBot = row.isBot
        resetModelSettings(preservePending = true)
    }
    /** Offered Share: a Task a person opened, as the server decides it. */
    var shareable by mutableStateOf(false)
        private set
    private fun markChannel() {
        isChannel = true
        readOnly = true
        draftAccessInvalidated = true
    }

    fun send(submission: ComposerSubmission): Boolean {
        if (isChannel || savingSteering) return false
        observationClock = RuntimeObservation.now()
        if (rejectedSubmission == null && keepsSends) return keepOffline(submission)
        if (submission.attachments.isEmpty()) return sendPrepared(submission)
        if (!canSubmit || isStreaming || (isNative && (canReply || canEnqueueSteering))) {
            error = Words(R.string.convtext_attachments_after_run)
            return false
        }
        if (uploadDraft != null) { error = Words(R.string.convtext_retry_attachments_first); return false }
        val pending = try { preparedTransfer?.takeIf { it.attachmentIds == submission.attachments.map { a -> a.id } } ?: transfers.retain(submission.attachments) }
            catch (e: Exception) { if (e is CancellationException) throw e; error = e.message; return false }
        uploadDraft = submission
        retainedTransfer = pending
        beginUpload()
        return true
    }
    fun retryUpload() {
        if (uploadBusy || uploadDraft == null || !canSubmit) return
        if (retainedTransfer == null) retainedTransfer = transfers.retain(uploadDraft!!.attachments)
        beginUpload()
    }
    fun cancelUpload() {
        uploadGeneration += 1
        retainedTransfer?.let { transfers.cancel(it) }
        uploadJob?.cancel()
        uploadJob = null
        retainedTransfer = null
        uploadBusy = false
        uploadError = Words(R.string.convtext_upload_cancelled)
    }
    fun discardUpload() {
        cancelUpload()
        uploadDraft?.attachments?.forEach { it.releaseOwnedCopy() }
        uploadDraft = null
        uploadProgress = null
        uploadError = null
    }
    private fun releaseAcceptedAttachmentCopies() {
        if (!submissionAccepted) return
        pendingSubmission?.attachments?.forEach { it.releaseOwnedCopy() }
        preparedTransfer?.payloads?.forEach { it.source?.release() }
        preparedTransfer = null
    }
    private fun beginUpload() {
        if (!hasAiAccess) return
        val draft = uploadDraft ?: return
        val pending = retainedTransfer ?: return
        val generation = ++uploadGeneration
        uploadBusy = true
        uploadError = null
        uploadJob = scope.launch {
            try {
                val ready = transfers.prepare(token, teamId, pending, allowed = { hasAiAccess }) { if (generation == uploadGeneration) uploadProgress = it }
                if (generation != uploadGeneration || !hasAiAccess) return@launch
                uploadBusy = false
                observationClock = RuntimeObservation.now()
                if (!canSubmit || isStreaming || (isNative && (canReply || canEnqueueSteering))) {
                    uploadError = Words(R.string.convtext_files_ready_wait)
                    return@launch
                }
                // A runtime gets the files from the structured part, as from iOS and Desktop; only the
                // built-in agent is told in words, which every client would otherwise show as typed.
                val transfer = if (isNative) ChatPart.Other(ready.part)
                    else ChatPart.Text(text = ready.instruction, state = ChatPart.StreamState.Done)
                if (sendPrepared(draft, transfer)) {
                    preparedTransfer = pending
                    uploadDraft = null
                    uploadProgress = null
                    retainedTransfer = null
                }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                if (generation == uploadGeneration && offline?.supported == true && connectionLost(e) && keepOffline(draft, transfer = pending.intent)) {
                    uploadDraft = null
                    uploadProgress = null
                    retainedTransfer = null
                } else uploadError = e.message ?: Words(R.string.convtext_upload_failed)
            }
            finally { if (generation == uploadGeneration) { uploadBusy = false; uploadJob = null } }
        }
    }

    private fun connectionLost(e: Throwable) = e is java.io.IOException || e is SseClient.Failure.FirstByteTimeout || e is SseClient.Failure.IdleTimeout ||
        e is NuphosApi.Failure.Offline || e is NuphosApi.Failure.Unreachable || e is NuphosApi.Failure.TimedOut

    /** Leaves [submission] on this device until the server takes it. [sent] is the turn that may already have carried it. */
    private fun keepOffline(submission: ComposerSubmission, transfer: AttachmentTransfers.Intent? = null, id: String = newId(), sent: TurnOptions? = null): Boolean {
        val chat = offline ?: return false
        val text = submission.text.trim()
        if (text.isEmpty() && submission.attachments.isEmpty()) return false
        if (chat.full) { error = Words(R.string.mexerica_offline_not_sent); return false }
        val attachments = submission.attachments
        if (attachments.isNotEmpty()) runCatching { transfers.retain(attachments) }.onFailure { error = it.message; return false }
        val first = messages.none { it.id != id } && chat.sends.isEmpty()
        val message = ChatMessage(id = id, role = ChatMessage.Role.User,
            parts = if (text.isEmpty()) emptyList() else listOf(ChatPart.Text(text = text, state = ChatPart.StreamState.Done)))
        suggestedPrompt = null
        error = null
        scope.launch {
            val mode = if (!first) null else sent?.permissionMode
                ?: (confirmFirstMode?.takeIf { permissionMode == PermissionMode.Bypass }?.invoke() ?: permissionMode).raw
            val body = AgentChatApi.ChatRequest(
                id = sessionId, teamId = teamId, messages = listOf(message.forWire), streamId = KeptSend.turnId(id), permissionMode = mode,
                credentialAccess = credentialAccess?.json, clientCapabilities = clientCapabilities,
                runtimeId = outgoingCreationBinding?.runtimeId, agentRuntime = outgoingCreationBinding?.agentRuntime,
                initialSessionConfig = initialModelPick.takeIf { first }, mexericaProjectId = initialProjectId.takeIf { first },
            )
            chat.keep(KeptSend(id, teamId, sessionId, text, requireNotNull(JsonValue.parse(AgentChatApi.chatJson(body))), System.currentTimeMillis(),
                state = if (sent == null) KeptState.Waiting else KeptState.Unconfirmed, first = first, structured = isNative, transfer = transfer), attachments) { kept ->
                if (kept) {
                    // The durable queue now owns this id, even while delivery remains uncertain.
                    if (retryUserMessage?.id == id) forgetRetry()
                    attachments.forEach { it.releaseOwnedCopy() }
                }
                else { rejectedSubmission = submission; error = Words(R.string.mexerica_offline_not_sent) }
            }
        }
        return true
    }

    /** The connection fell before the server said it has the message: it leaves the transcript and waits on this device. */
    private fun keepUnanswered(options: TurnOptions): Boolean {
        val message = pendingUserMessage ?: return false
        val submission = pendingSubmission ?: return false
        if (!keepOffline(submission, preparedTransfer?.intent, message.id, options)) return false
        messages = messages.filterNot { it.id == message.id }
        pendingUserMessage = null
        pendingSubmission = null
        preparedTransfer = null
        submissionPending = false
        isStreaming = false
        phaseLabel = null
        currentStreamId = null
        return true
    }

    private fun sendPrepared(submission: ComposerSubmission, transfer: ChatPart? = null): Boolean {
        observationClock = RuntimeObservation.now()
        val trimmed = submission.text.trim()
        val attachments = submission.attachments
        if ((trimmed.isEmpty() && attachments.isEmpty()) || !canSubmit ||
            (submission.queueOnly && submissionPending && !queuesBehindOwnTurn)) return false
        suggestedPrompt = null
        if (isNative && canEnqueueSteering && !submission.queueOnly) {
            if (attachments.isNotEmpty()) { error = Words(R.string.convtext_steering_text_only); return false }
            queued = queued + trimmed
            submitSteering()
            return true
        }
        if (!isNative && isStreaming) {
            if (attachments.isNotEmpty()) { error = Words(R.string.convtext_attachments_until_reply); return false }
            if (trimmed.isNotEmpty()) queued = queued + trimmed
            return true
        }
        if (queuesBehindOwnTurn) { releaseAcceptedAttachmentCopies(); pendingSubmission = null }
        val reply = isNative && canReply
        if (reply) lockRuntimeReply()
        submissionPending = true
        pendingSubmission = submission
        rejectedSubmission = null
        val parts = buildList {
            if (trimmed.isNotEmpty()) add(ChatPart.Text(text = trimmed, state = ChatPart.StreamState.Done))
            // Photos travel only as the transfer reference (MEP-392): never embed the bytes.
            transfer?.let(::add)
        }
        val message = retryUserMessage?.takeIf { retrySubmission == submission } ?: ChatMessage(role = ChatMessage.Role.User, parts = parts)
        submissionAccepted = false
        val waitsForTurn = submission.queueOnly && isNative && !reply && (runtimeTurnActive || sendQueues)
        scope.launch { dispatch(message, if (trimmed.isEmpty()) Words(R.string.convtext_photo_title) else trimmed, reply, waitsForTurn) }
        return true
    }

    /**
     * The server took the message, so the same words sent again are a new message with a new id.
     * An unclear failure keeps the id, or the message could be stored twice.
     */
    private fun acceptRetry(streamId: String) {
        if (ResendReceipt.matches(submissionStreamId, streamId, pendingUserMessage?.id, retryUserMessage?.id)) forgetRetry()
    }

    private fun forgetRetry() {
        retrySubmission = null
        retryUserMessage = null
    }

    fun clearRejectedSubmission() { rejectedSubmission = null }

    /** Retry only dispatches a new turn: while one is live it would queue the text and leave the bubble behind. */
    val canRetryRejected get() = rejectedSubmission != null && canSubmitNow &&
        !(isNative && canEnqueueSteering) && !(!isNative && isStreaming)

    /** Sends the rejected message again, with the id it had. */
    fun retryRejected() {
        val rejected = rejectedSubmission?.takeIf { canRetryRejected } ?: return
        rejectedSubmission = null
        if (!sendPrepared(rejected)) rejectedSubmission = rejected
    }

    /** Takes the rejected message back to edit it; its reason goes with it. */
    fun editRejected(): ComposerSubmission? {
        val rejected = rejectedSubmission ?: return null
        rejectedSubmission = null
        error = null
        blockedError = null
        return rejected
    }

    /** Whether a queued message can still be taken back: the first one may already be on its way into the turn. */
    fun canTakeQueued(index: Int) = !savingSteering && permissions.writable && index in queued.indices &&
        !(index == 0 && (steeringPending || steeringUnconfirmed))

    fun removeQueued(index: Int) {
        if (!canTakeQueued(index)) return
        if (index in queued.indices) queued = queued.toMutableList().also { it.removeAt(index) }
        if (queued.isEmpty()) { steeringRetryRequired = false; if (!steeringUnconfirmed) error = null }
    }

    private suspend fun dispatch(message: ChatMessage, titleText: String, reply: Boolean = false, waitsForTurn: Boolean = false) {
        if (!permissions.writable) { rejectedSubmission = pendingSubmission; pendingSubmission = null; submissionPending = false; return }
        val wasEmpty = messages.isEmpty()
        val lastAssistant = messages.indexOfLast { it.role == ChatMessage.Role.Assistant }
        if (lastAssistant >= 0 && !sendQueues && !waitsForTurn) {
            val updated = messages.toMutableList()
            updated[lastAssistant] = updated[lastAssistant].supersedePendingApprovals().finalizeIncompleteTools()
            messages = updated
        }
        localSenders.record(message.id, localSenderKey, currentLocalSender())
        if (messages.none { it.id == message.id }) messages = messages + message
        pendingUserMessage = message
        if (wasEmpty) {
            title = if (titleText.length > 32) titleText.take(32) + "…" else titleText
        }
        error = null
        stoppedByUser = false
        scrollToLatestRevision += 1
        val firstMode = if (wasEmpty && hasAiAccess) confirmedFirstMode() ?: return else null
        val held = confirmingFirstMode
        // The chat request stores the message with its sender; stored earlier without one, a later try could run it twice.
        if (offline?.supported != true || reply) syncTranscriptNow()
        if (!firstTurnGoesOut(held)) return
        if (!hasAiAccess) return
        // Sent again after a lost answer, the message finds the turn it may have started by this id.
        val streamId = if (offline?.supported == true && !reply) KeptSend.turnId(message.id) else newId()
        submissionStreamId = streamId
        startTurn(TurnOptions(streamId = streamId, resumeReason = if (reply) "runtime-reply" else null, permissionMode = firstMode?.raw, initialSessionConfig = if (wasEmpty) initialModelPick else null,
            mexericaProjectId = if (wasEmpty) initialProjectId else null))
    }

    /** iOS `ApprovalDecision`: a call is approved once or denied. */
    enum class ApprovalDecision { Once, Deny }

    /** The waiting action in plain words (MEP-1830); the call stays as it is. */
    suspend fun explainApproval(approvalId: String, locale: String) =
        ai.nuphos.android.mexerica.approvalexplain.ApprovalExplainApi.ask(token, teamId, sessionId, approvalId, locale)

    fun decide(toolCallId: String, decision: ApprovalDecision) {
        observationClock = RuntimeObservation.now()
        if (!permissions.writable || (isNative && !canReply) || submissionPending) return
        val found = findTool(toolCallId) ?: return
        val (mi, pi, part) = found
        if (part.state != ChatPart.Tool.State.ApprovalRequested) return
        submissionPending = true
        if (isNative) lockRuntimeReply(toolCallId)
        val updated = part.copy(
            state = ChatPart.Tool.State.ApprovalResponded,
            approval = part.approval?.copy(approved = decision != ApprovalDecision.Deny),
            startedAt = Instant.now().toEpochMilli().toDouble(),
        )
        replaceTool(mi, pi, updated)
        error = null
        scope.launch {
            try {
                if (!permissions.writable) {
                    submissionPending = false
                    replySubmissionPending = false
                    replaceTool(mi, pi, part)
                    return@launch
                }
                startTurn(TurnOptions(streamId = newId(), continueAfterInterruption = true, resumeReason = "approval-decision"))
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                submissionPending = false
                replySubmissionPending = false
                replaceTool(mi, pi, part)
                showError(e)
            }
        }
    }

    /** Mexerica: the durations the server offers for the plan-progress read this call waits on. */
    fun planStatusRequest(toolCallId: String) =
        ai.nuphos.android.mexerica.planstatus.PlanStatusContract.request(runtimeObservation?.snapshot, toolCallId)

    /** Mexerica: answers a plan-progress card on its own route; the turn goes on in the server and the poll follows it. */
    fun decidePlanStatus(request: ai.nuphos.android.mexerica.planstatus.PlanStatusRequest, answer: ai.nuphos.android.mexerica.planstatus.PlanStatusAnswer) {
        observationClock = RuntimeObservation.now()
        if (!permissions.writable || !canReply) return
        val (mi, pi, part) = findTool(request.toolCallId) ?: return
        if (part.state != ChatPart.Tool.State.ApprovalRequested) return
        submissionPending = true
        lockRuntimeReply(request.toolCallId)
        replaceTool(mi, pi, part.copy(
            state = ChatPart.Tool.State.ApprovalResponded,
            approval = part.approval?.copy(approved = answer != ai.nuphos.android.mexerica.planstatus.PlanStatusAnswer.Deny),
            startedAt = Instant.now().toEpochMilli().toDouble(),
        ))
        error = null
        scope.launch {
            try {
                answerPlanStatus(teamId, sessionId, request, answer)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                submissionPending = false
                replySubmissionPending = false
                findTool(request.toolCallId)?.let { (m, p, now) -> if (now.state == ChatPart.Tool.State.ApprovalResponded) replaceTool(m, p, part) }
                showError(e)
            }
        }
    }

    /** The last sign-in ask from this phone: the runtime it was about, what to say, and whether it went. */
    data class SignInAsk(val runtimeId: String, val status: String, val asked: Boolean)
    var signInAsk by mutableStateOf<SignInAsk?>(null)
        private set

    /** Asks whoever can sign this conversation's agent in, through their Inbox and a push. */
    suspend fun askSignIn(runtimeId: String) {
        signInAsk = try {
            val name = AgentChatApi.runtimeSignInAsk(token, teamId, runtimeId, sessionId)
            SignInAsk(runtimeId, Words(R.string.convtext_sign_in_asked, name), true)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            SignInAsk(runtimeId, e.message ?: Words(R.string.convtext_sign_in_ask_failed), false)
        }
    }

    suspend fun confirmProposedRule(ruleId: String): Boolean =
        canManage && runCatching { AgentChatApi.activatePolicyRule(token, ruleId) }.isSuccess

    suspend fun dismissProposedRule(ruleId: String): Boolean =
        canManage && runCatching { AgentChatApi.deletePolicyRule(token, ruleId) }.isSuccess

    suspend fun plan(planId: String): Plan {
        check(hasAiAccess) { Words(R.string.convtext_ai_consent_required) }
        return AgentChatApi.plan(token, teamId, planId)
    }

    /** The backend wakes the agent once the approval completes the plan's gate. */
    suspend fun approvePlan(planId: String): Plan {
        check(permissions.writable) { Words(R.string.convtext_read_only) }
        return AgentChatApi.updatePlan(token, teamId, planId, "approved")
    }

    suspend fun rejectPlan(planId: String): Plan {
        check(permissions.writable) { Words(R.string.convtext_read_only) }
        return AgentChatApi.updatePlan(token, teamId, planId, "rejected")
    }

    fun requestPlanChanges(reason: String) {
        send(Words(R.string.convtext_plan_changes_requested, reason))
    }

    /** Whoever may send here may react to any message, as on Desktop; a read-only viewer only sees reactions. */
    val canReact get() = permissions.writable && ai.nuphos.android.mexerica.reactions.MexericaReactionsStore.shared.capabilities(token).reactions

    /** The viewer's reactions not yet in the server's copy of the transcript. */
    val reactionDrafts = ReactionDrafts()

    /** Adds or removes [viewer]'s [emoji] on a message; false when it could not be saved and was taken back. */
    suspend fun react(messageId: String, emoji: String, viewer: Reactor, add: Boolean): Boolean {
        if (!canReact) return false
        val server = messages.firstOrNull { it.id == messageId }?.reactions ?: return false
        return reactionDrafts.set(messageId, server, emoji, viewer, add) {
            AgentChatApi.setReaction(token, teamId, sessionId, messageId, emoji, add)
        }
    }

    suspend fun rate(messageId: String, rating: String?) {
        if (!permissions.writable) return
        runCatching { AgentChatApi.feedback(token, teamId, sessionId, messageId, rating) }
        if (!hasAiAccess) return
        messages = messages.map { if (it.id == messageId) it.copy(feedback = rating) else it }
    }

    /**
     * Mexerica (MEP-1429): the first turn's mode, asked again; null when Stop came meanwhile, and the turn does not go out.
     * Stop stays live until the turn starts (firstTurnGoesOut).
     */
    private suspend fun confirmedFirstMode(): PermissionMode? {
        val confirm = confirmFirstMode?.takeIf { permissionMode == PermissionMode.Bypass } ?: return permissionMode
        confirmingFirstMode = true
        isStreaming = true
        val mode = confirm()
        if (confirmingFirstMode) return mode.also { permissionMode = it }
        dropStoppedFirstTurn(mayBeStored = false)
        return null
    }

    /** After the transcript write: false when Stop came while it was on its way, and the turn does not go out. */
    private fun firstTurnGoesOut(held: Boolean): Boolean {
        if (!held || confirmingFirstMode) return true.also { confirmingFirstMode = false }
        dropStoppedFirstTurn(mayBeStored = true)
        return false
    }

    /** The stopped first turn comes back to edit or send again; one the transcript write may have stored goes again with the same id. */
    private fun dropStoppedFirstTurn(mayBeStored: Boolean) {
        pendingUserMessage?.let { pending ->
            messages = messages.filterNot { it.id == pending.id }
            if (mayBeStored) { retryUserMessage = pending; retrySubmission = pendingSubmission }
        }
        pendingUserMessage = null
        rejectedSubmission = pendingSubmission
        pendingSubmission = null
        submissionPending = false
    }

    fun stop() {
        observationClock = RuntimeObservation.now()
        if (confirmingFirstMode) { confirmingFirstMode = false; isStreaming = false; stoppedByUser = true; return }
        if (!canCancel) return
        if (isNative) {
            cancelRequested = true
            scope.launch {
                try {
                    if (!hasAiAccess) return@launch
                    // The runtime never heard the Stop; the server ended the turn on its side. Say so, or the tap looks ignored.
                    if (RuntimeApi.cancel(token, teamId, sessionId) == "runtime_unreachable") {
                        cancelRequested = false
                        error = Words(R.string.convtext_stop_runtime_unreachable)
                        scrollToLatestRevision += 1
                    }
                }
                catch (e: Exception) {
                    if (e is CancellationException) throw e
                    cancelRequested = false
                    showError(e)
                    // The reader asked for this and may be far up the transcript: show them why it didn't happen.
                    scrollToLatestRevision += 1
                }
            }
            return
        }
        stoppedByUser = true
        streamJob?.cancel()
        streamJob = null
        val i = messages.indexOfLast { it.role == ChatMessage.Role.Assistant }
        if (i >= 0) {
            val finalized = messages[i].finalizeIncompleteTools(Words(R.string.convtext_stopped_by_user)).copy(stoppedByUser = true)
            val r = UIStreamReducer(finalized).also { it.finishStreamingParts() }
            messages = messages.toMutableList().also { it[i] = r.message }
        }
        isStreaming = false
        phaseLabel = null
        queued = emptyList()
        currentStreamId?.let { streamId ->
            endedStreamId = streamId
            scope.launch { if (hasAiAccess) AgentChatApi.abort(token, streamId) }
        }
        scheduleTranscriptSync(250)
    }

    data class TurnOptions(
        val streamId: String,
        val explicitResume: Boolean = false,
        val resumeFrom: Int = 0,
        val continueAfterInterruption: Boolean = false,
        val resumeReason: String? = null,
        val permissionMode: String? = null,
        val initialSessionConfig: Map<String, String>? = null,
        val mexericaProjectId: String? = null,
    )

    private sealed class TurnResult {
        data class Completed(val sawTurnComplete: Boolean, val paused: Paused?) : TurnResult()
        data class Failed(val message: String, val definiteRejection: Boolean = false, val blocked: AgentChatApi.Conflict.RuntimeBlocked? = null) : TurnResult()
        data object Aborted : TurnResult()
        /** The server holds the message in the session queue; the idle poll follows its turn. */
        data object Queued : TurnResult()
        /** No answer came and this device keeps the message, to send it again. */
        data class Unanswered(val message: String) : TurnResult()
        /** The turn's stream is gone but a run is live: attach to that one. */
        data class Follow(val options: TurnOptions) : TurnResult()
    }

    private data class Paused(val reason: String, val detail: JsonValue?) {
        val autoResumable: Boolean get() = reason == "model-silence" || reason == "tool-execution-timeout"
    }

    private fun startTurn(options: TurnOptions) {
        if (!hasAiAccess) return
        streamJob?.cancel()
        transportGeneration += 1
        val generation = transportGeneration
        isStreaming = true
        error = null
        turnStartedAt = Instant.now()
        currentStreamId = options.streamId
        followingOnly = options.explicitResume && !submissionPending && pendingUserMessage == null
        streamJob = scope.launch {
            var options = options
            while (isActive && hasAiAccess) {
                val result = runTurn(options, generation)
                if (!hasAiAccess) return@launch
                if (result is TurnResult.Completed) endedStreamId = options.streamId
                when (result) {
                    TurnResult.Aborted -> return@launch
                    TurnResult.Queued -> {
                        queuedSends += 1
                        submissionAccepted = true // HTTP 202 transfers ownership even without an SSE frame.
                        acceptRetry(options.streamId)
                        pendingUserMessage?.let { pending -> messages = messages.filterNot { it.id == pending.id } }
                        pendingUserMessage?.let { mexericaQueue.noteQueued(it.id, attachments = pendingSubmission?.attachments.orEmpty().isNotEmpty()) }
                        releaseAcceptedAttachmentCopies()
                        pendingSubmission = null
                        pendingUserMessage = null
                        serverQueue.refresh()
                        finishTurn(null)
                        return@launch
                    }
                    is TurnResult.Unanswered -> {
                        if (!keepUnanswered(options)) finishTurn(result.message, false)
                        return@launch
                    }
                    is TurnResult.Failed -> {
                        finishTurn(result.message, result.definiteRejection)
                        blockedError = result.blocked?.let { result.message to it }
                        return@launch
                    }
                    is TurnResult.Follow -> {
                        startTurn(result.options)
                        return@launch
                    }
                    is TurnResult.Completed -> {
                        if (isNative) { releaseAcceptedAttachmentCopies(); submissionPending = false; replySubmissionPending = false; pendingSubmission = null; runtimeRecoveryRequired = false; isStreaming = false; phaseLabel = null; reloadFromServer(); return@launch }
                        if (!result.sawTurnComplete && (result.paused == null || result.paused.autoResumable) && autoResumeAttempts < 10) {
                            autoResumeAttempts += 1
                            finalizeOrphans()
                            options = TurnOptions(streamId = newId(), continueAfterInterruption = true)
                            currentStreamId = options.streamId
                            continue
                        }
                        if (!result.sawTurnComplete && result.paused != null) {
                            finishTurn(describeStall(result.paused))
                            return@launch
                        }
                        finishTurn(null)
                        return@launch
                    }
                }
            }
        }
    }

    private fun finishTurn(message: String?) = finishTurn(message, false)

    private fun finishTurn(message: String?, definiteRejection: Boolean) {
        submissionPending = false
        if (message != null && pendingSubmission != null) {
            if (definiteRejection && !submissionAccepted) {
                // The server never took it: its bubble goes, and sending the draft again brings it back with the same id.
                pendingUserMessage?.let { pending -> messages = messages.filterNot { it.id == pending.id } }
                rejectedSubmission = pendingSubmission
                retrySubmission = pendingSubmission
                retryUserMessage = pendingUserMessage
                pendingSubmission = null
                runtimeRecoveryRequired = false
            } else {
                rejectedSubmission = null
                runtimeRecoveryRequired = true
            }
            isStreaming = false
            phaseLabel = null
            error = message
            scope.launch { reloadFromServer() }
            return
        }
        if (message == null) releaseAcceptedAttachmentCopies()
        if (isNative) {
            pendingSubmission = null
            if (message != null) runtimeRecoveryRequired = true
            isStreaming = false; phaseLabel = null; error = message
            scope.launch { reloadFromServer() }; return
        }
        finalizeOrphans()
        val i = messages.indexOfLast { it.role == ChatMessage.Role.Assistant }
        if (i >= 0) {
            val r = UIStreamReducer(messages[i]).also { it.finishStreamingParts() }
            messages = messages.toMutableList().also { it[i] = r.message }
        }
        isStreaming = false
        phaseLabel = null
        currentStreamId = null
        if (message != null) {
            error = message
            scheduleTranscriptSync(250)
        } else if (messages.lastOrNull()?.let { it.role == ChatMessage.Role.Assistant && !it.hasRenderableContent } == true) {
            error = Words(R.string.convtext_empty_reply)
            scheduleTranscriptSync(250)
        }
        if (message == null && bounceClientOnlyTools()) return
        scope.launch {
            if (message == null) reloadFromServer()
            if (message == null && queued.isNotEmpty()) {
                val next = queued.first()
                queued = queued.drop(1)
                dispatch(ChatMessage.user(next), next)
            }
        }
    }

    private fun bounceClientOnlyTools(): Boolean {
        val i = messages.indexOfLast { it.role == ChatMessage.Role.Assistant }
        if (isNative || !permissions.writable || i < 0) return false
        var bounced = false
        val parts = messages[i].parts.toMutableList()
        for (pi in parts.indices) {
            val t = parts[pi] as? ChatPart.Tool ?: continue
            if (t.isClientOnlyTool && t.state == ChatPart.Tool.State.InputAvailable &&
                (t.approval == null || t.approval.approved == true)
            ) {
                parts[pi] = t.copy(
                    state = ChatPart.Tool.State.OutputAvailable,
                    output = JsonValue.obj("ok" to JsonValue.Bool(false), "error" to JsonValue.Str("Local tools are not available in the Mexerica Android app.")),
                    completedAt = Instant.now().toEpochMilli().toDouble(),
                )
                bounced = true
            }
        }
        if (!bounced) return false
        messages = messages.toMutableList().also { it[i] = messages[i].copy(parts = parts) }
        startTurn(TurnOptions(streamId = newId(), resumeReason = "client-tool"))
        return true
    }

    private fun refreshMetadata(detail: AgentConversationDetail, observedAt: Double, watchReadRevision: Long) {
        isBot = detail.avatar != null && !detail.isChannel
        shareable = detail.shareable ?: !isBot
        if (observedAt >= nextPromptChangedAt) {
            nextPrompt = detail.nextPrompt
            suggestedPrompt = NextPrompt.offer(sessionId, null, detail.promptSuggestion, nextPrompt)?.text
        }
        if (watchReadRevision == watchRevision) watching = detail.watching
        isArchived = detail.archivedAt != null
        readOnly = detail.readOnly ?: false
        timelineEvents = detail.timelineEvents
        waitingAnswers = detail.waitingAnswers.associate { it.requestId to it.note }
        if (rewinder.follow(detail)) rewound = true
        isOwner = detail.isOwner ?: false
        if (!isOwner) downloads = emptyList()
        manages = detail.canManage ?: isOwner
        archives = detail.canArchive ?: manages
        hasActiveRun = detail.activeRun != null
        canCancelRun = detail.canCancelRun ?: false
        canRespondToRun = detail.canRespondToRun ?: false
        serverMetadataObserved = true
        runtimeId = detail.runtimeId
        agentRuntime = detail.agentRuntime
        val key = runtimeId to agentRuntime
        if (modelRuntimeKey != key || (modelSettings == null && modelScopeActive)) {
            // The first read keeps what an earlier launch held; a moved runtime drops it.
            val first = modelRuntimeKey == null
            modelRuntimeKey = key
            resetModelSettings(preservePending = first)
        }
        runtimeDeviceLabel = detail.runtimeLabel?.takeIf { it.isNotBlank() }
        detail.runtimeState?.let { receiveRuntime(it, observedAt) }
        detail.title?.takeIf { it.isNotEmpty() }?.let { title = it }
        if (detail.isChannel) markChannel()
        if (isNative && !steeringUnconfirmed && !steeringRetryRequired && queued.isNotEmpty()) submitSteering()
    }

    private fun receiveRuntime(snapshot: JsonValue, observedAt: Double) {
        val next = RuntimeObservation(snapshot, observedAt)
        if (runtimeObservation?.accepts(next) != false) {
            runtimeObservation = next
            val now = RuntimeObservation.now()
            if (next.allows("reply", now)) {
                val waitKey = runtimeWaitKey(next)
                val priorWaits = repliedWaitKey?.split("|").orEmpty().toSet()
                val differentWait = waitKey != null && priorWaits.isNotEmpty() && waitKey.split("|").none { it in priorWaits }
                if (!replySubmissionPending || differentWait) {
                    submissionPending = false
                    replySubmissionPending = false
                }
            } else if (next.fresh(now) && snapshot["schemaVersion"]?.numberValue == 2.0 &&
                snapshot["actions"]?.get("reply")?.boolValue == false && replySubmissionPending
            ) {
                submissionPending = false
                replySubmissionPending = false
            }
            if (snapshot["actions"]?.get("cancel")?.boolValue == false) cancelRequested = false
        }
        observationClock = RuntimeObservation.now()
    }

    private fun runtimeWaitKey(observation: RuntimeObservation?): String? {
        val waits = observation?.snapshot?.get("requests")?.arrayValue?.mapNotNull { it["waitId"]?.stringValue }?.sorted().orEmpty()
        return waits.takeIf { it.isNotEmpty() }?.joinToString("|")
    }

    private fun lockRuntimeReply(toolCallId: String? = null) {
        replySubmissionPending = true
        val matched = runtimeObservation?.snapshot?.get("requests")?.arrayValue?.firstOrNull {
            toolCallId != null && (it["ref"]?.stringValue == toolCallId || it["waitId"]?.stringValue == toolCallId)
        }
        repliedWaitKey = matched?.get("waitId")?.stringValue ?: runtimeWaitKey(runtimeObservation)
    }

    /** Keep the refused message and everything behind it in order, without stopping the running turn. */
    private fun keepRefusedSteering(text: String): Boolean {
        val chat = offline ?: return false
        val waiting = queued
        if (!chat.supported || waiting.firstOrNull() != text || waiting.size > ai.nuphos.android.mexerica.offline.OfflineChat.MAX_SENDS ||
            !permissions.writable || !permissions.reply || isArchived || isChannel || movingAgent) return false
        val batch = waiting.map { words ->
            val message = ChatMessage.user(words)
            val request = AgentChatApi.ChatRequest(
                id = sessionId, teamId = teamId, messages = listOf(message.forWire), streamId = KeptSend.turnId(message.id),
                credentialAccess = credentialAccess?.json, clientCapabilities = clientCapabilities,
            )
            val body = JsonValue.parse(AgentChatApi.chatJson(request)) ?: return false
            KeptSend(message.id, teamId, sessionId, words, body, System.currentTimeMillis(), structured = true)
        }
        savingSteering = true
        chat.keepRefused(batch) { saved ->
            savingSteering = false
            if (!hasAiAccess || queued !== waiting) return@keepRefused
            if (saved) {
                queued = emptyList()
                steeringRetryRequired = false
            } else {
                steeringRetryRequired = true
                error = Words(R.string.mexerica_offline_not_sent)
            }
        }
        return true
    }

    private fun submitSteering() {
        if (!canSteer || steeringRetryRequired || queued.isEmpty()) return
        val text = queued.first()
        val assistantId = messages.lastOrNull { it.role == ChatMessage.Role.Assistant }?.id
        val generation = transportGeneration
        val pending = PendingSteering(text, assistantId, steeringReceiptIds())
        steeringPending = true
        scope.launch {
            try {
                if (!permissions.reply || runtimeObservation?.allows("steer", RuntimeObservation.now()) != true || steeringUnconfirmed) return@launch
                val id = steerRuntime(token, teamId, sessionId, text)
                if (!hasAiAccess) return@launch
                if (queued.firstOrNull() == text) queued = queued.drop(1)
                addSteering(id, text, assistantId)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                if (!hasAiAccess) return@launch
                if (refusedSteering(e) && keepRefusedSteering(text)) return@launch
                if (RuntimeApi.definitelyRejected(e)) {
                    steeringRetryRequired = true
                    showError(e, Words(R.string.convtext_steering_rejected))
                } else {
                    steeringHold = pending
                    error = Words(R.string.convtext_steering_unconfirmed)
                    reconcileSteeringReceipts()
                }
            } finally {
                steeringPending = false
            }
            if (generation == transportGeneration && error == null) submitSteering()
        }
    }

    fun retryQueued(): Boolean {
        if (!steeringRetryRequired || !canSteer || queued.isEmpty()) return false
        steeringRetryRequired = false
        error = null
        submitSteering()
        return true
    }

    fun recoverRuntime(): Boolean {
        if (!hasAiAccess) return false
        val streamId = currentStreamId ?: return false
        if (!runtimeRecoveryRequired || isStreaming || !loaded || loadError != null) return false
        startTurn(TurnOptions(streamId, explicitResume = true, resumeFrom = streamCursors[streamId] ?: 0))
        return true
    }

    private fun followOptions(active: String?): TurnOptions? {
        if (active == null || active == endedStreamId || (isStreaming && active == currentStreamId)) return null
        return TurnOptions(active, explicitResume = true, resumeFrom = if (isNative || runtimeRecoveryRequired) streamCursors[active] ?: 0 else 0)
    }

    private fun addSteering(id: String, text: String, assistantId: String?) = addSteering(id, text, assistantId, null)

    private fun addSteering(id: String, text: String, assistantId: String?, metadata: JsonValue?) {
        messages = RuntimeTranscript.steering(id, text, assistantId, messages, metadata)
        reconcileSteeringReceipts()
    }

    private fun steeringReceiptIds(): Set<String> = messages.flatMap { it.parts }.filterIsInstance<ChatPart.Data>()
        .filter { it.name == "steering" }.mapNotNull { it.data["id"]?.stringValue }.toSet()

    private fun reconcileSteeringReceipts() {
        val pending = steeringHold ?: return
        val confirmed = messages.firstOrNull { it.id == pending.assistantId }?.parts?.filterIsInstance<ChatPart.Data>()?.any {
            it.name == "steering" && it.data["text"]?.stringValue == pending.text &&
                it.data["id"]?.stringValue?.let { id -> id !in pending.existingIds } == true
        } == true
        if (!confirmed) return
        if (queued.firstOrNull() == pending.text) queued = queued.drop(1)
        steeringHold = null
        if (error == Words(R.string.convtext_steering_unconfirmed)) error = null
    }

    private fun adoptMessages(server: List<ChatMessage>, serverBase: Int) {
        if (server.isEmpty()) return
        rewound = false
        val old = messages
        val oldBase = baseIndex
        messages = server.mapIndexed { index, message ->
            val matched = old.firstOrNull { it.id == message.id } ?: run {
                val localIndex = serverBase + index - oldBase
                val local = old.getOrNull(localIndex)
                val serverUser = server.take(index).lastOrNull { it.role == ChatMessage.Role.User }
                val localUser = old.take(maxOf(0, localIndex)).lastOrNull { it.role == ChatMessage.Role.User }
                local?.takeIf { message.role == ChatMessage.Role.Assistant && it.role == message.role && serverUser != null && serverUser.id == localUser?.id }
            }
            steeringHold?.takeIf { it.assistantId == matched?.id && matched?.role == ChatMessage.Role.Assistant }?.let { pending ->
                steeringHold = pending.copy(assistantId = message.id)
            }
            if (matched != null) streamAssistantIds.entries.filter { it.value == matched.id }.forEach { it.setValue(message.id) }
            val receipts = matched?.parts?.filter { it is ChatPart.Data && it.name == "steering" }.orEmpty()
            var merged = message
            for (receipt in receipts.filterIsInstance<ChatPart.Data>()) {
                val id = receipt.data["id"]?.stringValue ?: continue
                merged = RuntimeTranscript.steering(id, receipt.data["text"]?.stringValue.orEmpty(), merged.id,
                    listOf(merged), receipt.data["metadata"]).single()
            }
            merged
        }
        baseIndex = serverBase
        reconcileSteeringReceipts()
    }

    /**
     * A reaction changes no message but `transcriptUpdatedAt`, so a read that brings nothing newer
     * still brings who reacted with what; the messages themselves stay as they are here.
     */
    private fun adoptReactions(server: List<ChatMessage>) {
        val byId = server.associate { it.id to it.reactions }
        if (messages.none { m -> byId[m.id]?.let { it != m.reactions } == true }) return
        messages = messages.map { m -> byId[m.id]?.takeIf { it != m.reactions }?.let { m.copy(reactions = it) } ?: m }
    }

    private fun reconcileAdmission(detail: AgentConversationDetail) {
        // A resend whose run ended while the phone was offline ends quietly, with nothing to recover.
        if (rejectedSubmission == null && retryUserMessage?.let { ResendReceipt.hasReply(detail.messages, it.id) } == true) {
            retrySubmission?.attachments?.forEach { it.releaseOwnedCopy() }
            forgetRetry()
        }
        if (!runtimeRecoveryRequired) return
        val userId = pendingUserMessage?.id ?: return
        val canonicalReply = ResendReceipt.hasReply(detail.messages, userId)
        val idle = detail.activeRun == null && (!isNative || detail.runtimeState?.get("actions")?.get("send")?.boolValue == true)
        if (canonicalReply && idle) {
            submissionAccepted = true
            if (retryUserMessage?.id == userId) forgetRetry()
            releaseAcceptedAttachmentCopies()
            pendingSubmission = null
            runtimeRecoveryRequired = false
        }
    }

    suspend fun reloadFromServer() {
        if (!hasAiAccess) return
        delay(400)
        if (!hasAiAccess || (isStreaming && !isNative)) return
        val generation = transportGeneration
        val observedAt = RuntimeObservation.now()
        val watchReadRevision = watchRevision
        val detail = runCatching { readDetail(token, teamId, sessionId) }.getOrNull()
        if (generation != transportGeneration || movingAgent || !hasAiAccess) return
        if (detail == null) { recallRows = emptySet(); return }
        refreshMetadata(detail, observedAt, watchReadRevision)
        reconcileAdmission(detail)
        if (isStreaming) { recallRows = emptySet(); readTranscript = null; return }
        val serverTotal = (detail.messagesFirstIndex ?: 0) + detail.messages.size
        if (isNative || rewound || serverTotal >= baseIndex + messages.size) { adoptMessages(detail.messages, detail.messagesFirstIndex ?: 0); keep(detail) }
        else adoptReactions(detail.messages)
        recordReadTranscript(detail)
        lastSyncedSignature = signature()
    }

    private var shownBefore = false
    // The stream is a turn started elsewhere, followed here, not one this app sent.
    private var followingOnly = false

    suspend fun pollWhileIdle() {
        if (!hasAiAccess) return
        // Back on a chat it showed before (or back in the foreground), the first read is at once,
        // not after 3 s (#3526). A first open has just loaded it: reading again then would race that load.
        var wait = !shownBefore
        shownBefore = true
        try {
            while (coroutineContext.isActive && hasAiAccess) {
                if (wait) delay(3_000)
                wait = true
                if (!hasAiAccess) return
                observationClock = RuntimeObservation.now()
                if (readLost) { load(); continue }
                if (!loaded || loadError != null || movingAgent || (!isNative && isStreaming)) continue
                val generation = transportGeneration
                val observedAt = RuntimeObservation.now()
                val watchReadRevision = watchRevision
                val detail = runCatching { readDetail(token, teamId, sessionId) }.getOrNull()
                if (generation != transportGeneration || movingAgent || !hasAiAccess) continue
                if (detail == null) { recallRows = emptySet(); continue }
                refreshMetadata(detail, observedAt, watchReadRevision)
                reconcileAdmission(detail)
                val run = detail.activeRun
                val follow = followOptions(run?.streamId)
                if (follow != null) {
                    adoptBeforeFollowing(detail)
                    startTurn(follow)
                    continue
                }
                if (!isStreaming) adoptReactions(detail.messages)
                if (!isStreaming && (isNative || rewound || (detail.messagesFirstIndex ?: 0) + detail.messages.size > baseIndex + messages.size)) {
                    adoptMessages(detail.messages, detail.messagesFirstIndex ?: 0)
                    recordReadTranscript(detail)
                    lastSyncedSignature = signature()
                    keep(detail)
                } else if (!isStreaming && messages == detail.messages) {
                    recordReadTranscript(detail)
                } else {
                    recallRows = emptySet()
                    readTranscript = null
                }
            }
        } finally {
            stopFollowing()
        }
    }

    /**
     * Off screen (the chat left, or the app in the background): stop following a turn started
     * elsewhere, as Desktop does (#3526). It keeps running on the server, and this app's own
     * sends keep streaming. Back on screen, the poll follows it again from where it is.
     */
    private fun stopFollowing() {
        if (!isStreaming || !followingOnly) return
        transportGeneration += 1
        streamJob?.cancel()
        streamJob = null
        isStreaming = false
        phaseLabel = null
    }

    private fun adoptBeforeFollowing(detail: AgentConversationDetail) {
        rewound = false
        recallRows = emptySet()
        readTranscript = null
        if (isNative) adoptMessages(detail.messages, detail.messagesFirstIndex ?: 0)
        else {
            val lastUser = detail.messages.indexOfLast { it.role == ChatMessage.Role.User }
            messages = if (lastUser >= 0) detail.messages.take(lastUser + 1) else detail.messages
            baseIndex = detail.messagesFirstIndex ?: 0
        }
    }

    private fun resumeAssistantIndex(streamId: String, cursor: Int): Int? {
        if (!isNative || cursor <= 0) return null
        val id = streamAssistantIds[streamId] ?: return null
        return messages.indexOfFirst { it.id == id && it.role == ChatMessage.Role.Assistant }.takeIf { it >= 0 }
    }

    private val clientCapabilities get() = mapOf(
        "localTools" to JsonValue.Bool(false),
        "serverQueue" to JsonValue.Bool(true),
        "secretCard" to JsonValue.Bool(true),
        "actionUndo" to JsonValue.Bool(true),
        "taskUndo" to JsonValue.Bool(true),
        "chartTypes" to JsonValue.Arr(listOf("area", "bar", "line", "pie", "donut").map(JsonValue::Str)),
        "uiCatalog" to JsonValue.Arr(MexericaUiCatalog.announced.map(JsonValue::Str)),
        TurnPauses.ANNOUNCED,
    )

    private suspend fun runTurn(options: TurnOptions, generation: Int): TurnResult {
        val cursor = RuntimeFrameCursor(options.resumeFrom)
        var resumeFrom = options.resumeFrom
        var reconnects = 0
        var freshRetries = 0
        var idleTimeouts = 0
        var gatewayRetries = 0
        var notReadyRetries = 0
        var forceFresh = false
        var usedFreshFallback = false
        var accepted = false
        var sendFullTranscript = false
        var rebaseTo: Int? = null
        var toolExecutionMayHaveStarted = false
        var sawTurnComplete = false
        var paused: Paused? = null
        var lastErrorText: String? = null
        var assistantIndex: Int? = resumeAssistantIndex(options.streamId, options.resumeFrom)
        var reducer: UIStreamReducer? = assistantIndex?.let { UIStreamReducer(messages[it]) }

        while (coroutineContext.isActive && hasAiAccess) {
            val shouldResume = !forceFresh && (options.explicitResume || reconnects > 0 || resumeFrom > 0 || (isNative && accepted))
            forceFresh = false
            val window = transcriptWindow(full = sendFullTranscript, rebase = rebaseTo)
            val firstPost = resumeFrom == 0 && !accepted
            val body = AgentChatApi.ChatRequest(
                id = sessionId,
                teamId = teamId,
                messages = window.messages.map { it.forWire },
                baseIndex = window.baseIndex.takeIf { it > 0 },
                streamId = options.streamId,
                resume = shouldResume,
                resumeFrom = resumeFrom,
                continueAfterInterruption = if (options.continueAfterInterruption && firstPost) true else null,
                resumeReason = if (firstPost) options.resumeReason else null,
                permissionMode = options.permissionMode,
                credentialAccess = credentialAccess?.json,
                clientCapabilities = clientCapabilities,
                runtimeId = if (shouldResume == true) null else outgoingCreationBinding?.runtimeId,
                agentRuntime = if (shouldResume == true) null else outgoingCreationBinding?.agentRuntime,
                initialSessionConfig = if (firstPost && !shouldResume) options.initialSessionConfig else null,
                mexericaProjectId = if (firstPost && !shouldResume) options.mexericaProjectId else null,
            )
            var needsFreshRetry = false
            // A signed-out or out-of-usage runtime fails every retry the same way.
            var runtimeCannotRun = false
            var terminal = false
            var queuedByServer = false
            var streamError: Throwable? = null
            try {
                if (!hasAiAccess) return TurnResult.Aborted
                val request = AgentChatApi.chatRequest(token, body)
                readEvents(request)
                    .catch { e -> streamError = e }
                    .collect { event ->
                        if (generation != transportGeneration || movingAgent || !hasAiAccess) return@collect
                        if (event.data == "[DONE]") return@collect
                        val frame = JsonValue.parse(event.data) ?: return@collect
                        resumeFrom = cursor.decoded(frame)
                        streamCursors[options.streamId] = resumeFrom
                        if (pendingSubmission != null) submissionAccepted = true
                        val type = frame["type"]?.stringValue ?: return@collect
                        accepted = true
                        if (type == "error") {
                            val code = frame["errorCode"]?.stringValue
                            if (code == "stream_unresumable") endedStreamId = options.streamId
                            // The stream is gone, not failed: the server holds what the run did, so the turn ends
                            // quietly and the transcript is read, as for a run that completed.
                            if (code == "stream_unresumable" && (sawTurnComplete || isNative)) return@collect
                            // Another turn took the runtime mid-start; the server put the message back at the head of the queue.
                            if (code == "message_queued") { queuedByServer = true; throw Terminal() }
                            val incompatible = code == "chat_model_incompatible"
                            val noModel = ai.nuphos.android.mexerica.replyfailure.ReplyFailure.noModelWords(frame["errorText"]?.stringValue)
                            lastErrorText = if (incompatible) Words(R.string.reply_failed_chat_model_incompatible)
                                else noModel ?: frame["errorText"]?.stringValue ?: Words(R.string.convtext_agent_error)
                            runtimeCannotRun = incompatible || noModel != null || code == "runtime_auth_required" || code == "runtime_usage_exhausted"
                            needsFreshRetry = true
                            return@collect
                        }
                        reconnects = 0
                        idleTimeouts = 0
                        if (type == "atlas-stream-done") {
                            if (!needsFreshRetry) terminal = true
                            throw Terminal()
                        }
                        if (type in setOf("tool-input-available", "tool-output-available", "tool-output-error", "tool-approval-request")) {
                            toolExecutionMayHaveStarted = true
                        }
                        if (type == "atlas-turn-complete") sawTurnComplete = true
                        if (type == "atlas-turn-paused") {
                            paused = Paused(frame["reason"]?.stringValue ?: "other", frame["detail"])
                        }
                        autoResumeAttempts = 0
                        if (pendingSubmission != null) acceptRetry(options.streamId)
                        handle(frame, type, assistantIndex, reducer).also {
                            assistantIndex = it.first
                            reducer = it.second
                            assistantIndex?.let { index -> messages.getOrNull(index)?.id?.let { id -> streamAssistantIds[options.streamId] = id } }
                        }
                    }
            } catch (_: Terminal) {
                // ended by atlas-stream-done
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                streamError = e
            }
            val err = streamError
            if (err is CancellationException) return TurnResult.Aborted
            if (queuedByServer || err is SseClient.Failure.Queued) return TurnResult.Queued
            if (err != null && offline?.supported == true && pendingSubmission != null && !accepted && resumeFrom == 0 && !options.explicitResume &&
                !options.continueAfterInterruption && options.resumeReason == null &&
                (connectionLost(err) || (err is SseClient.Failure.BadStatus && err.code >= 500)))
                return TurnResult.Unanswered(Words(R.string.convtext_delivery_unconfirmed))
            if (err is SseClient.Failure.BadStatus) {
                if (pendingSubmission != null && !accepted && err.code >= 500) return TurnResult.Failed(Words(R.string.convtext_delivery_unconfirmed))
                val conflict = AgentChatApi.conflict(err.code, err.rawBody ?: err.body)
                val code = (conflict as? AgentChatApi.Conflict.Other)?.code
                when {
                    // The runtime refused the start and the server put the message back in its queue: it wasn't refused.
                    code == "message_queued" -> return TurnResult.Queued
                    // A resume for a conversation the server never created: send it as the first request, as iOS does.
                    shouldResume && resumeFrom == 0 && !options.explicitResume && !usedFreshFallback &&
                        ((err.code == 404 && code == "not_found") ||
                            (!isNative && pendingSubmission == null && conflict is AgentChatApi.Conflict.StreamNotResumable)) -> {
                        usedFreshFallback = true
                        if (conflict is AgentChatApi.Conflict.StreamNotResumable) {
                            val detail = runCatching { readDetail(token, teamId, sessionId) }.getOrNull()
                                ?: return TurnResult.Failed(conflict.message ?: conflict.toString())
                            val sent = messages.lastOrNull { it.role == ChatMessage.Role.User }?.id
                            when (val next = StreamGone.decide(detail.messages, detail.activeRun?.streamId, sent)) {
                                is StreamGone.Follow -> {
                                    val follow = followOptions(next.streamId) ?: return TurnResult.Failed(conflict.message ?: conflict.toString())
                                    adoptBeforeFollowing(detail)
                                    return TurnResult.Follow(follow)
                                }
                                StreamGone.Replied -> {
                                    adoptMessages(detail.messages, detail.messagesFirstIndex ?: 0)
                                    return TurnResult.Completed(sawTurnComplete = true, paused = null)
                                }
                                StreamGone.Resend -> Unit
                            }
                        }
                        forceFresh = true
                        continue
                    }
                    // As with an expired stream frame: the run is gone, not failed, so the turn ends quietly.
                    isNative && conflict is AgentChatApi.Conflict.StreamNotResumable -> {
                        endedStreamId = options.streamId
                        return TurnResult.Completed(sawTurnComplete = true, paused = null)
                    }
                    conflict is AgentChatApi.Conflict.TranscriptOutOfSync && !sendFullTranscript -> {
                        if (conflict.storedMessageCount != null && rebaseTo == null) rebaseTo = conflict.storedMessageCount else sendFullTranscript = true
                        continue
                    }
                    // A send the server queue doesn't take can still meet a runtime that is starting up.
                    code == "runtime_not_accepting_message" && !accepted && notReadyRetries < 30 -> {
                        notReadyRetries += 1
                        phaseLabel = Words(R.string.convtext_phase_waiting_runtime)
                        delay(backoff(notReadyRetries, 0.5, 3.0).toLong())
                        continue
                    }
                    // Messages here the server never stored: take the server's transcript.
                    code == "invalid_message_batch" && !accepted -> {
                        runCatching { readDetail(token, teamId, sessionId) }.getOrNull()?.let { adoptMessages(it.messages, it.messagesFirstIndex ?: 0) }
                        return TurnResult.Failed(Words(R.string.convtext_task_reloaded), definiteRejection = true)
                    }
                    // A restart answers so for longer than one try: a run already followed waits as for any lost connection.
                    isNative && (accepted || options.explicitResume) && conflict is AgentChatApi.Conflict.Other && err.code in GATEWAY && reconnects < 20 -> {
                        reconnects += 1
                        phaseLabel = Words(R.string.convtext_phase_reconnecting)
                        delay(backoff(reconnects, 0.5, 3.0).toLong())
                        continue
                    }
                    conflict is AgentChatApi.Conflict.Other && reconnects == 0 && err.code in GATEWAY && gatewayRetries < 3 -> {
                        gatewayRetries += 1
                        delay(backoff(gatewayRetries, 0.7, 5.0).toLong())
                        if (!isNative && !options.explicitResume) {
                            forceFresh = true
                            resumeFrom = 0
                            cursor.reset()
                        }
                        continue
                    }
                    else -> {
                        if (conflict is AgentChatApi.Conflict.StreamNotResumable) endedStreamId = options.streamId
                        return TurnResult.Failed(conflict.message ?: conflict.toString(), err.code in 400..499 && err.code != 408 && !accepted && !shouldResume,
                            conflict as? AgentChatApi.Conflict.RuntimeBlocked)
                    }
                }
            }
            if (err is SseClient.Failure.IdleTimeout) {
                if (pendingSubmission != null && !accepted && resumeFrom == 0) return TurnResult.Failed(Words(R.string.convtext_delivery_unconfirmed))
                idleTimeouts += 1
                if (idleTimeouts > 3) return TurnResult.Failed(Words(R.string.convtext_connection_quiet))
                reconnects = 0
                continue
            }
            if (err != null && err !is Terminal) {
                reconnects += 1
                phaseLabel = Words(R.string.convtext_phase_reconnecting)
                if (reconnects > 20) return TurnResult.Failed(err.message ?: Words(R.string.convtext_connection_lost))
                delay(backoff(reconnects, 0.5, 5.0).toLong())
                continue
            }
            if (!coroutineContext.isActive) return TurnResult.Aborted
            if (needsFreshRetry) {
                if (isNative || options.explicitResume || toolExecutionMayHaveStarted || runtimeCannotRun) {
                    return TurnResult.Failed(lastErrorText ?: Words(R.string.convtext_agent_error))
                }
                freshRetries += 1
                if (freshRetries > 3) return TurnResult.Failed(lastErrorText ?: Words(R.string.convtext_agent_error))
                assistantIndex?.let { i ->
                    if (i in messages.indices) messages = messages.toMutableList().also { it.removeAt(i) }
                }
                assistantIndex = null
                reducer = null
                forceFresh = true
                resumeFrom = 0
                cursor.reset()
                delay(backoff(freshRetries, 0.6, 4.0).toLong())
                continue
            }
            if (terminal || sawTurnComplete) return TurnResult.Completed(sawTurnComplete, paused)
            reconnects += 1
            phaseLabel = Words(R.string.convtext_phase_reconnecting)
            if (reconnects > 20) return TurnResult.Failed(Words(R.string.convtext_connection_lost))
            delay(backoff(reconnects, 0.5, 5.0).toLong())
        }
        return TurnResult.Aborted
    }

    private class Terminal : Exception()

    private fun handle(
        frame: JsonValue,
        type: String,
        assistantIndex: Int?,
        reducer: UIStreamReducer?,
    ): Pair<Int?, UIStreamReducer?> {
        if (pendingSubmission != null) submissionAccepted = true
        var idx = assistantIndex
        var red = reducer
        when (type) {
            "runtime-state" -> {
                if (agentRuntime != "nuphos" && frame["snapshot"] != null) nativeAdmissionObserved = true
                frame["snapshot"]?.let { receiveRuntime(it, RuntimeObservation.frameObservedAt(RuntimeObservation.now(), System.currentTimeMillis().toDouble(), frame["emittedAt"]?.numberValue)) }
                return idx to red
            }
            "atlas-transcript-snapshot" -> {
                val snapshot = decodeMessages(frame["messages"])
                adoptMessages(snapshot, 0)
                return null to null
            }
            "atlas-turn-start" -> {
                messages = RuntimeTranscript.userTurn(decodeMessages(frame["messages"]), messages)
                return null to null
            }
            "data-steering" -> {
                val data = frame["data"]
                val id = data?.get("id")?.stringValue
                val target = idx?.let { messages.getOrNull(it)?.id }
                    ?: messages.lastOrNull()?.takeIf { it.role == ChatMessage.Role.Assistant }?.id
                if (id != null) addSteering(id, data["text"]?.stringValue.orEmpty(), target, data["metadata"])
                if (red != null && idx != null) messages.getOrNull(idx)?.let { red.message = it }
                return idx to red
            }
            "phase" -> {
                phaseLabel = phaseLabel(frame["phase"]?.stringValue)
                return idx to red
            }
            "atlas-turn-complete", "atlas-turn-paused" -> {
                if (type == "atlas-turn-complete") releaseAcceptedAttachmentCopies()
                submissionPending = false
                replySubmissionPending = false
                pendingSubmission = null
                runtimeRecoveryRequired = false
                phaseLabel = null
                return idx to red
            }
            "atlas-turn-guard" -> {
                turnPauses.guard(frame)
                return idx to red
            }
            "atlas-autonomous-turn-start" -> {
                val id = frame["messageId"]?.stringValue ?: return idx to red
                messages = RuntimeTranscript.autonomous(id, messages)
                idx = messages.indexOfFirst { it.id == id }
                red = UIStreamReducer(messages[idx])
                return idx to red
            }
            "authorization-decision" -> {
                val callId = frame["toolCallId"]?.stringValue ?: return idx to red
                val found = findTool(callId) ?: return idx to red
                replaceTool(found.first, found.second, found.third.copy(authorization = frame))
                return idx to red
            }
            "memory-ingest" -> {
                applyMemoryIngest(frame, idx)
                return idx to red
            }
            "memory-provenance" -> {
                val result = applyMemoryProvenance(frame, idx, red)
                return result
            }
        }
        if (type == "start") {
            val messageId = frame["messageId"]?.stringValue
            val existing = messages.indexOfFirst { it.id == messageId && it.role == ChatMessage.Role.Assistant }
            if (existing >= 0) { idx = existing; red = UIStreamReducer(messages[existing]) }
        }
        if (idx == null) {
            val m = ChatMessage(role = ChatMessage.Role.Assistant, parts = emptyList())
            messages = messages + m
            idx = messages.lastIndex
            red = UIStreamReducer(m)
        }
        val i = idx ?: return idx to red
        if (i !in messages.indices) return idx to red
        if (red == null) red = UIStreamReducer(messages[i])
        if (type == "start") phaseLabel = phaseLabel ?: Words(R.string.convtext_phase_thinking)
        if (type in setOf("text-delta", "reasoning-delta", "tool-input-start")) phaseLabel = null
        if (type in setOf("tool-output-available", "tool-output-denied")) phaseLabel = null
        val outcome = red.apply(frame)
        val updated = red.message.copy(createdAt = messages[i].createdAt ?: Instant.now(), turnOrigin = messages[i].turnOrigin)
        messages = messages.toMutableList().also { it[i] = updated }
        if (outcome == UIStreamReducer.Outcome.Error) error = ai.nuphos.android.mexerica.replyfailure.ReplyFailure.noModelWords(red.errorText) ?: red.errorText
        return idx to red
    }

    private fun decodeMessages(value: JsonValue?): List<ChatMessage> = value?.arrayValue?.mapNotNull {
        runCatching { Http.json.decodeFromString(ChatMessage.serializer(), Http.json.encodeToString(JsonValue.serializer(), it)) }.getOrNull()
    }.orEmpty()

    private fun applyMemoryProvenance(frame: JsonValue, assistantIndex: Int?, reducer: UIStreamReducer?): Pair<Int?, UIStreamReducer?> {
        val recalled = (frame["recalledPersonalIds"]?.arrayValue?.size ?: 0) + (frame["recalledTeamIds"]?.arrayValue?.size ?: 0)
        val fetched = frame["fetchedIds"]?.arrayValue?.size ?: 0
        var idx = assistantIndex
        var red = reducer
        if (idx == null) {
            val m = ChatMessage(role = ChatMessage.Role.Assistant, parts = emptyList())
            messages = messages + m
            idx = messages.lastIndex
            red = UIStreamReducer(m)
        }
        val i = idx ?: return idx to red
        val key = "${frame["sessionId"]?.stringValue.orEmpty()}/${frame["turnKey"]?.stringValue.orEmpty()}"
        val parts = messages[i].parts.filter { part ->
            if (part is ChatPart.Other && part.value["type"]?.stringValue == "memory-provenance") {
                val k = "${part.value["sessionId"]?.stringValue.orEmpty()}/${part.value["turnKey"]?.stringValue.orEmpty()}"
                k != key
            } else true
        }.toMutableList()
        if (recalled + fetched > 0) parts.add(0, ChatPart.Other(frame))
        messages = messages.toMutableList().also { it[i] = messages[i].copy(parts = parts) }
        if (red != null) red.message = red.message.copy(parts = parts)
        return idx to red
    }

    private fun applyMemoryIngest(frame: JsonValue, assistantIndex: Int?) {
        val i = assistantIndex ?: messages.indexOfLast { it.role == ChatMessage.Role.Assistant }
        if (i < 0) return
        val eventId = frame["eventId"]?.stringValue ?: UUID.randomUUID().toString()
        val created = frame["memoriesCreated"]?.numberValue ?: 0.0
        val updatedCount = frame["memoriesUpdated"]?.numberValue ?: 0.0
        val ok = frame["status"]?.stringValue == "ok" && frame["jobStatus"]?.stringValue == "succeeded" && created + updatedCount > 0
        val parts = messages[i].parts.filterNot {
            it is ChatPart.Other && it.value["type"]?.stringValue == "memory-ingest" && it.value["eventId"]?.stringValue == eventId
        }.toMutableList()
        if (ok) parts += ChatPart.Other(frame)
        messages = messages.toMutableList().also { it[i] = messages[i].copy(parts = parts) }
    }

    private data class Window(val messages: List<ChatMessage>, val baseIndex: Int)

    private fun transcriptWindow(full: Boolean, rebase: Int?): Window {
        val base = rebase ?: baseIndex
        val lastUser = messages.indexOfLast { it.role == ChatMessage.Role.User }
        val from = if (full || lastUser <= 0) 0 else lastUser
        // The server keeps its first `baseIndex` messages and replaces the rest with what's sent. Starting
        // after any message this app can't read is what keeps that message there.
        val start = maxOf(from, messages.indexOfLast { it.isUnreadable } + 1)
        return Window(messages.drop(start), base + start)
    }

    private fun signature(): Int {
        var h = sessionId.hashCode()
        h = 31 * h + title.hashCode()
        h = 31 * h + baseIndex
        for (m in messages) {
            h = 31 * h + m.id.hashCode()
            h = 31 * h + m.role.hashCode()
            h = 31 * h + m.wireParts.joinToString { it.json.compact }.hashCode()
        }
        return h
    }

    private fun scheduleTranscriptSync(afterMs: Long) {
        transcriptSyncJob?.cancel()
        transcriptSyncJob = scope.launch {
            delay(afterMs)
            syncTranscriptNow()
        }
    }

    suspend fun syncTranscriptNow() {
        if (!canManage || fromDevice || isNative || serverOwnedTranscript || messages.isEmpty()) return
        // Writing this list back would replace messages on the server that this app can't read.
        if (messages.any { it.isUnreadable }) return
        val sig = signature()
        if (sig == lastSyncedSignature) return
        val wire = messages.map { it.forWire }
        try {
            val skipped = writeTranscript(token, teamId, sessionId, title, wire, if (transcriptFullResend) null else (transcriptRebasedTo ?: baseIndex))
            if (skipped in setOf("server_authoritative", "slack_bound")) serverOwnedTranscript = true
            lastSyncedSignature = sig
        } catch (e: AgentChatApi.Conflict.TranscriptOutOfSync) {
            if (e.storedMessageCount != null && transcriptRebasedTo == null && !transcriptFullResend) {
                transcriptRebasedTo = e.storedMessageCount
            } else {
                transcriptFullResend = true
            }
            if (!hasAiAccess) return
            runCatching {
                writeTranscript(token, teamId, sessionId, title, wire, if (transcriptFullResend) null else transcriptRebasedTo)
            }.onSuccess { lastSyncedSignature = sig }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            Log.d(TAG, "transcript sync failed: $e")
        }
    }

    private fun findTool(callId: String): Triple<Int, Int, ChatPart.Tool>? {
        for (mi in messages.indices.reversed()) {
            for (pi in messages[mi].parts.indices) {
                val t = messages[mi].parts[pi] as? ChatPart.Tool
                if (t?.toolCallId == callId) return Triple(mi, pi, t)
            }
        }
        return null
    }

    private fun replaceTool(mi: Int, pi: Int, part: ChatPart.Tool) {
        val parts = messages[mi].parts.toMutableList()
        parts[pi] = part
        messages = messages.toMutableList().also { it[mi] = messages[mi].copy(parts = parts) }
    }

    private fun finalizeOrphans() {
        val i = messages.indexOfLast { it.role == ChatMessage.Role.Assistant }
        if (i >= 0) messages = messages.toMutableList().also { it[i] = messages[i].finalizeIncompleteTools() }
    }

    /** Revoke local work and unsent copies without cancelling the server run. */
    fun disposeForConsent() {
        suggestedPrompt = null
        localSenders.clear()
        localSenderKey = null
        currentLocalSender = { null }
        deactivateQueue()
        downloads = emptyList()
        timelineEvents = emptyList()
        waitingAnswers = emptyMap()
        modelScopeActive = false
        resetModelSettings()
        initialModelPick = null
        initialProjectId = null
        linkedResources.invalidate()
        recallRows = emptySet()
        readTranscript = null
        readGeneration++
        detailLoadGeneration++
        consentDisposed = true
        transportGeneration += 1
        uploadGeneration += 1
        scope.cancel()
        retainedTransfer?.let { transfers.cancel(it) }
        val unsent = listOfNotNull(uploadDraft, rejectedSubmission, retrySubmission) +
            listOfNotNull(pendingSubmission.takeIf { !submissionAccepted })
        unsent.flatMap { it.attachments }.distinctBy { it.id }.forEach { it.releaseOwnedCopy() }
        if (!submissionAccepted) preparedTransfer?.payloads?.forEach { it.source?.release() }
        uploadDraft = null
        rejectedSubmission = null
        pendingSubmission = null
        pendingUserMessage = null
        retrySubmission = null
        retryUserMessage = null
        retainedTransfer = null
        preparedTransfer = null
        queued = emptyList()
        uploadBusy = false
        uploadProgress = null
        uploadError = null
        isStreaming = false
        phaseLabel = null
        submissionPending = false
        replySubmissionPending = false
        steeringPending = false
        steeringHold = null
        credentialAccess = null
    }

    private fun newId() = UUID.randomUUID().toString().lowercase()

    private fun backoff(attempt: Int, base: Double, cap: Double): Double =
        min(cap, base * 2.0.pow(maxOf(0, attempt - 1).toDouble())) * 1000

    private fun describeStall(paused: Paused) = when (paused.reason) {
        "model-silence" -> Words(R.string.convtext_stall_model_silence)
        "tool-execution-timeout" -> Words(R.string.convtext_stall_tool_timeout)
        "output-budget" -> Words(R.string.convtext_stall_output_budget)
        "turn-deadline" -> Words(R.string.convtext_stall_turn_deadline)
        "content-filter" -> Words(R.string.convtext_stall_content_filter)
        "shutdown" -> Words(R.string.convtext_stall_shutdown)
        else -> Words(R.string.convtext_stall_interrupted)
    }

    companion object {
        private const val TAG = "nuphos.chat"
        private val GATEWAY = setOf(502, 503, 504, 520, 521, 522, 523, 524)

        /** A chat that does not exist yet. It keeps what it holds where every chat does (#5636). */
        fun fresh(token: String, teamId: String, binding: ai.nuphos.android.data.RuntimeBinding? = null, kept: LaunchChats? = null) =
            ChatSession(token, teamId, creationRuntimeBinding = binding, kept = kept).also { it.loaded = true }

        fun phaseLabel(phase: String?): String? = when (phase) {
            "request-accepted" -> Words(R.string.convtext_phase_starting)
            "saving-turn" -> Words(R.string.convtext_phase_saving)
            "building-context" -> Words(R.string.convtext_phase_building_context)
            "loading-credentials" -> Words(R.string.convtext_phase_loading_credentials)
            "preparing-tools" -> Words(R.string.convtext_phase_preparing_tools)
            "building-prompt" -> Words(R.string.convtext_phase_building_prompt)
            "recalling-memory" -> Words(R.string.convtext_phase_recalling_memory)
            "preparing-model" -> Words(R.string.convtext_phase_preparing_model)
            "connecting-model" -> Words(R.string.convtext_phase_connecting)
            "thinking" -> Words(R.string.convtext_phase_thinking)
            else -> null
        }
    }

    // Last, once every property above holds its first value.
    init { openOnKept() }
}

private val HELD_PICK = kotlinx.serialization.builtins.MapSerializer(
    kotlinx.serialization.serializer<String>(), kotlinx.serialization.serializer<String>())
