// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useMemo, useState } from 'react'

import { api } from '../../../api'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { runtimeIsExecuting, runtimeAllows } from '../../../lib/runtimeExecution'
import { PlanStrip } from '../../../mexerica/bot-plan/PlanStrip'
import { liveTurnPlan } from '../../../mexerica/bot-plan/read'
import { useRefusedSend } from '../../../mexerica/bot-topics/refusedSend'
import { useBotTopicName } from '../../../mexerica/bot-topics/topics'
import { ReplyAnnouncement } from '../../../mexerica/chat/ReplyAnnouncement'
import { runtimeConfirmedStop, stopAnnouncement } from '../../../mexerica/chat/stopAnnouncement'
import { QuoteBanner } from '../../../mexerica/chat-quote/QuoteBanner'
import { useConversationQuote } from '../../../mexerica/chat-quote/useConversationQuote'
import { ChatUiTeamContext } from '../../../mexerica/chat-ui/chatUiTeam'
import { useSpeakerBox } from '../../../mexerica/chat/useSpeakerBox'
import { useCastComposer } from '../../../mexerica/project-agents/useCastComposer'
import { CitationDraftKeyContext } from '../../../mexerica/citations/citationContext'
import { ComputerWaitRecoveryCards } from '../../../mexerica/computer-wait/ComputerWaitRecovery'
import { promoteQueued } from '../../../mexerica/computer-wait/promote'
import { onLocalRuntime } from '../../../mexerica/computer-wait/sendFields'
import { moveNoticeSeen } from '../../../mexerica/conversation-move/moveFlow'
import { moveKey } from '../../../mexerica/conversation-move/moveStore'
import { continueReply, ContinueReplyContext } from '../../../mexerica/cut-reply/continueReply'
import { FollowConfirmationSlot } from '../../../mexerica/follow-confirmation/FollowConfirmationSlot'
import { GmailReviewPanel } from '../../../mexerica/gmail-review/GmailReviewPanel'
import { ConversationHeldMessages } from '../../../mexerica/held-messages/HeldMessages'
import { useFollowUpCommands } from '../../../mexerica/mail/follow-up-intent'
import { McpElicitationPanel } from '../../../mexerica/mcp-extras/McpElicitationPanel'
import { McpCatalogApproval } from '../../../mexerica/McpCatalogApproval'
import { MethodProposalDock } from '../../../mexerica/method-proposal/MethodProposalDock'
import { heldInFull } from '../../../mexerica/queue/held'
import { MexericaQueuedStrip } from '../../../mexerica/queue/MexericaQueuedStrip'
import { firstSteerableQueuedId } from '../../../mexerica/queue/sendFirstQueued'
import { useQueueCapabilities } from '../../../mexerica/queue/state'
import { PlanFirstSlot } from '../../../mexerica/plan-first/PlanFirstSlot'
import { TurnGuardNotice } from '../../../mexerica/turn-guards/TurnGuardNotice'
import { TurnPauseSlot } from '../../../mexerica/turn-pause/TurnPauseSlot'
import { MexericaLiveCall } from '../../../mexerica/voice/live-call/LiveCall'
import { suspendedControl } from '../../../mexerica/voice/suspended-control'
import { useVoiceSuspension } from '../../../mexerica/voice/useVoiceSuspension'
import { VoiceSuspendedNotice } from '../../../mexerica/voice/VoiceSuspendedNotice'
import { useTaskWhereYouLeftOff } from '../../../mexerica/where-you-left-off/TaskWhereYouLeftOff'
import { cardAsides } from '../../../views/inbox/dismissQuestion'
import { unsentPlace } from '../../../views/inbox/unsentAnswers'
import { cardAnswers } from '../../../views/inbox/useInbox'
import { VisualizePromptContext, useLocalPromptSeed } from '../visualize/visualizePromptContext'

import { useScrollbarInset } from '../../../mexerica/berga/screen/useScrollbarInset'
import { useWaitingLine } from '../../../mexerica/berga/screen/useWaitingLine'

import { ChatColumn } from './ChatColumn'
import { Composer } from './Composer'
import { composerDraftKey } from './composerDrafts'
import { sentHistory } from './composerRecall'
import { ConnectCardContext } from './connectCardContext'
import { unconfirmedChatNotice } from './conversationCatchUp'
import { ConversationPlaceholder } from './ConversationPlaceholder'
import { useConversationRuntimeControl } from './conversationRuntimeControl'
import { DelayedPanelReveal } from './homeAnimation'
import { canEditMessage } from './messageEdit'
import { OfflineQueuedStrip } from './OfflineQueuedStrip'
import { AuthorizationActionContext } from './parts'
import { ownsPermissionMode } from './permissionModeMenu'
import { canStopTurn, usageHoldNotice, waitingMessages } from './queuedAutoSend'
import { matchInputRequest } from './replyTarget'
import { RetainedConversations } from './RetainedConversations'
import { canQueuePastApproval } from './sendRouting'
import { serverHasConversation } from './sessionActions'
import { TurnSwitchAgentContext } from './turnFailureActions'
import { latestFailedPart } from './turnRetry'
import { ConversationRefreshContext } from './turnRetryContext'
import { useCardSend } from './useCardSend'
import { useOfferedSend } from './useOfferedSend'
import { useOfflineOutbox } from './useOfflineOutbox'
import { useSignInHold } from './useSignInHold'
import { useTurnFailureActions } from './useTurnFailureActions'
import { useViewOnlyNotice } from './useViewOnlyNotice'

import type { ConnectCardContextValue } from './connectCardContext'
import type { PanelViewCtx } from './ctx'
import type { Message } from './model'

// The home page lives next door; re-exported so call sites keep one import.
export { PanelHomePage } from './panelHomeView'

export function PanelConversationPage({ c }: { c: PanelViewCtx }) {
  const {
    activePlanCanAct,
    activeTab,
    authorizationContextValue,
    bypassBySession,
    conversationDropRef,
    dockCurrentSession,
    focusComposerOnOpen,
    forkConversation,
    onDockToSidebar,
    handleMessageFeedback,
    isTeamAdmin,
    loadEarlierMessages,
    onOpenNuphosLink,
    onOpenAgentSettings,
    onPromptConsumed,
    pendingPromptReady,
    removeQueued,
    moveQueuedUp,
    retractLatest,
    steerQueued,
    selectBypassMode,
    sendInActive,
    setTabs,
    stopActive,
    switchingConversation,
    teamId,
    url,
    conversationCredentialSelector,
    visibleConversationCredentialSelector,
  } = c

  const { runtimeControl, topicRepick } = useConversationRuntimeControl(c)
  const signInHold = useSignInHold(activeTab)
  const readOnlyNotice = useViewOnlyNotice(c)
  const questions = c.openQuestions
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)
  const { agentMenu, turnSwitch } = useTurnFailureActions(c, runtimeControl)
  // Whether a card is still open is the record's to say (cardAnswerState), whatever the composer replies to.
  const canReply = activeTab !== null && !activeTab.readOnly
  // The fork needs the chat stored on the server; each message is then gated on its author.
  const editableSessionId =
    activeTab && !activeTab.readOnly && !activeTab.unsaved ? activeTab.sessionId : undefined
  const foreignChat = Boolean(activeTab?.foreign)
  const currentUserId = useCurrentUser()?.id
  const offline = useOfflineOutbox(c, currentUserId, 'conversation')
  // Mexerica (MEP-796): a stored conversation can hold a send on the server for its offline computer.
  const queueCapabilities = useQueueCapabilities()
  const activeMessages = activeTab?.messages
  const history = useMemo(
    () => sentHistory(activeMessages ?? [], currentUserId, foreignChat),
    [activeMessages, currentUserId, foreignChat],
  )
  // Visualizations and follow-up chips seed this conversation's own composer.
  const prompt = useLocalPromptSeed(
    pendingPromptReady,
    onPromptConsumed,
    Boolean(activeTab && !activeTab.readOnly),
    JSON.stringify([teamId, activeTab?.sessionId]),
  )
  // A send refused mid-way because its computer went offline, with the server's offer (MEP-796).
  const offered = useOfferedSend(activeTab, setTabs, sendInActive, prompt.actions?.insert)

  useRefusedSend(activeTab?.sessionId, prompt.actions?.insert)

  const localDelivery = {
    isOffline: offline.isOffline,
    keeps: offline.keeps,
    computerWait: Boolean(
      queueCapabilities.computerWait &&
      activeTab &&
      onLocalRuntime(activeTab.runtimeId) &&
      serverHasConversation(activeTab),
    ),
    offered,
  }
  // Every message in the transcript receives these handlers. Stable identities
  // keep the messages memoized when this page renders again — opening the dock,
  // a background refresh — instead of rendering the whole transcript each time.
  const fork = useStableCallback(forkConversation)
  const stableSendInActive = useStableCallback(sendInActive)
  const continuing = useMemo(
    () => continueReply(activeTab, (text) => stableSendInActive(text, [])),
    [activeTab, stableSendInActive],
  )
  const handleLoadEarlier = useStableCallback((tabId: string) => void loadEarlierMessages(tabId))
  const hasActiveTab = activeTab !== null
  const activeSessionId = activeTab?.sessionId ?? ''
  const savedSessionId =
    activeTab && serverHasConversation(activeTab) ? activeTab.sessionId : undefined
  const activeReadOnly = activeTab?.readOnly
  const quote = useConversationQuote({
    sessionId: activeSessionId,
    readOnly: activeReadOnly === true,
    composerEl: composer,
    fallbackAuthorName:
      activeTab?.isBot && activeTab.title.trim() ? activeTab.title.trim() : undefined,
    onSend: (text, filePaths, mentions, mode, completeWait, replyTo, onSendFailed, modelHint) =>
      sendInActive(
        text,
        filePaths,
        undefined,
        undefined,
        mentions,
        mode,
        undefined,
        completeWait,
        replyTo,
        onSendFailed,
        modelHint,
      ),
  })
  const activeForeign = activeTab?.foreign
  const cardSend = useCardSend(activeSessionId, questions, sendInActive)
  const connectCardValue = useMemo<ConnectCardContextValue>(
    () => ({
      credentials: activeReadOnly ? undefined : conversationCredentialSelector,
      send: cardSend,
      answer: canReply ? cardAnswers(teamId, activeSessionId, questions) : undefined,
      unsent: (card) =>
        unsentPlace(teamId, activeSessionId, questions && matchInputRequest(card, questions)),
      // Offered only on a card that can be answered, so `answer` already gates it.
      ...(hasActiveTab
        ? cardAsides(
            teamId,
            { sessionId: activeSessionId, readOnly: activeReadOnly, foreign: activeForeign },
            questions,
          )
        : {}),
      // Only the owner provides a secret; it lands on their runtime.
      saveSecret:
        !hasActiveTab || activeReadOnly || activeForeign
          ? undefined
          : async (name, value) =>
              (await api.agentSaveSecret(activeSessionId, name, value, teamId)).path,
      openQuestions: questions,
    }),
    [
      activeForeign,
      activeReadOnly,
      activeSessionId,
      canReply,
      cardSend,
      conversationCredentialSelector,
      hasActiveTab,
      questions,
      teamId,
    ],
  )
  const editMessage = useMemo(
    () =>
      editableSessionId
        ? {
            allowed: (message: Message) => canEditMessage(message, currentUserId, foreignChat),
            edit: (messageId: string, text: string) =>
              void fork(editableSessionId, { messageId, text }),
          }
        : undefined,
    [currentUserId, editableSessionId, foreignChat, fork],
  )
  const modelSession =
    activeTab && savedSessionId && !activeTab.foreign && teamId
      ? {
          sessionId: savedSessionId,
          teamId,
          runtimeId: activeTab.runtimeId,
          settingsAt: activeTab.timelineEvents?.findLast(
            (event) => event.kind === 'settings_changed',
          )?.at,
          setTopicModel: topicRepick?.setModel,
        }
      : undefined
  // Only the owner decides who has access, so only they are offered an invite
  // for the teammates they mention.
  const inviteSessionId = activeTab?.foreign ? undefined : activeTab?.sessionId
  // Undefined until the task's own mode is known, never a default before it.
  const ownMode = activeTab && ownsPermissionMode(activeTab) ? activeTab : undefined
  // Mexerica: on but suspended by a voice request; only what is shown changes (voice/VoiceSuspendedNotice).
  // Read for whoever looks at the conversation; the control below is only its owner's.
  const voiceSuspension = useVoiceSuspension(savedSessionId, activeTab?.streaming ?? false)
  const bypassControl = suspendedControl(
    ownMode
      ? { active: bypassBySession[ownMode.sessionId], onSelect: selectBypassMode }
      : undefined,
    ownMode?.sessionId,
    ownMode ? voiceSuspension : undefined,
  )

  const shown = activeTab && !switchingConversation ? activeTab : null
  const conversationRefresh = useMemo(
    () =>
      shown && currentUserId && c.visible && !shown.streaming
        ? {
            scope: JSON.stringify([currentUserId, teamId, shown.id, shown.sessionId]),
            sessionId: shown.sessionId,
            partId:
              shown.error === unconfirmedChatNotice()
                ? undefined
                : latestFailedPart(shown.messages),
            refresh: c.refreshConversation,
          }
        : null,
    [
      c.refreshConversation,
      c.visible,
      currentUserId,
      shown?.error,
      shown?.id,
      shown?.messages,
      shown?.sessionId,
      shown?.streaming,
      teamId,
    ],
  )
  // Mexerica: images only for the chat on screen, never one still being switched to or from.
  const imageScope = shown && modelSession?.sessionId === shown.sessionId ? modelSession : undefined
  const waiting = shown ? waitingMessages(shown) : []
  const usageHold = shown && usageHoldNotice(shown.queueHeld)
  const hasPendingApproval = Boolean(shown?.approvalCards?.length)
  const firstSteerableId = shown
    ? firstSteerableQueuedId(
        waiting,
        runtimeAllows(shown.runtimeState, 'steer') &&
          !shown.readOnly &&
          !signInHold &&
          !usageHold &&
          !hasPendingApproval,
        heldInFull,
      )
    : undefined
  const sendFirstQueued =
    shown && firstSteerableId ? () => void steerQueued(shown.id, firstSteerableId) : undefined
  const serverQueue = shown && (waiting.length > 0 || usageHold) && (
    <MexericaQueuedStrip
      sessionId={shown.sessionId}
      teamId={teamId}
      items={waiting}
      composerHasFocus={() => {
        const focused = composer?.ownerDocument.activeElement

        return Boolean(composer?.contains(focused ?? null) && focused?.matches('.atlas-composer'))
      }}
      approval={signInHold ?? usageHold}
      canSteer={runtimeAllows(shown.runtimeState, 'steer')}
      onRemove={(queuedId) => void removeQueued(shown.id, queuedId)}
      onMoveUp={(queuedId) => void moveQueuedUp(shown.id, queuedId)}
      onSteer={(queuedId) => void steerQueued(shown.id, queuedId)}
      onPromote={(item) => void promoteQueued(setTabs, shown, teamId, item)}
      onRetry={(item) => {
        if (item.deliveryUnconfirmed) return
        // The request may have reached the server, so take it back before sending again.
        removeQueued(shown.id, item.id)
          .then(async (gone) => {
            if (gone) await sendInActive(item.text, item.filePaths, item.turnKind)
          })
          .catch(() => {})
      }}
    />
  )
  const running =
    shown && !shown.readOnly && (shown.streaming || runtimeIsExecuting(shown.runtimeState))
  const plan = useMemo(
    () => (running && shown ? liveTurnPlan(shown.messages) : null),
    [running, shown],
  )
  // Mexerica (MEP-1777): what changed since the person last looked at this conversation.
  const leftOff = useTaskWhereYouLeftOff({
    tab: shown,
    teamId,
    userId: currentUserId,
    visible: c.visible && c.showingConversationPage,
    questions,
    box: composer,
  })
  const waitingLine = useWaitingLine(
    teamId ?? '',
    currentUserId ?? '',
    Boolean(shown?.berga && !shown.foreign && !shown.readOnly),
    (sessionId) => void c.openConversation(sessionId),
  )

  useScrollbarInset(composer, shown?.sessionId, Boolean(shown?.berga))
  // Only when there is something to show: a node here also silences the prompt suggestion.
  const aboveStatus =
    plan || quote.activeQuote || leftOff || waitingLine ? (
      <>
        {leftOff}
        {plan && <PlanStrip {...plan} />}
        {quote.activeQuote && (
          <QuoteBanner quote={quote.activeQuote} onCancel={quote.clearActiveQuote} />
        )}
        {waitingLine}
      </>
    ) : undefined
  const voiceHeld = shown && <VoiceSuspendedNotice suspension={voiceSuspension} />
  const heldRecovery =
    !shown?.readOnly && shown?.computerWaitRecovery?.length ? (
      <ComputerWaitRecoveryCards
        key={JSON.stringify([currentUserId, teamId, shown.sessionId])}
        items={shown.computerWaitRecovery}
        sessionId={shown.sessionId}
        teamId={teamId}
        insert={prompt.actions?.insert}
      />
    ) : null
  const heldMessages = shown && !shown.readOnly && teamId && (
    <ConversationHeldMessages teamId={teamId} sessionId={shown.sessionId} />
  )
  const queued = (
    <>
      {offline.items.length > 0 && (
        <OfflineQueuedStrip
          items={offline.items}
          offline={offline.isOffline}
          busy={offline.busy}
          onTry={offline.retry}
          onDiscard={offline.discard}
        />
      )}
      {serverQueue}
      {heldRecovery}
      {heldMessages}
      {voiceHeld}
    </>
  )
  // What the empty chat's composer and a started one share.
  const latest = shown?.messages.at(-1)
  const topicName = useBotTopicName(
    teamId ?? '',
    teamId ? shown?.botTopicOf : undefined,
    shown?.sessionId ?? null,
  )
  const followUp = useFollowUpCommands(
    shown?.berga &&
      !shown.foreign &&
      !shown.readOnly &&
      !shown.unsaved &&
      !shown.slackThread &&
      !shown.botTopicOf &&
      teamId &&
      currentUserId &&
      c.visible &&
      c.showingConversationPage
      ? { teamId, userId: currentUserId }
      : undefined,
    shown?.sessionId,
  )
  const speakerBox = useSpeakerBox()
  const composerProps = shown && {
    outbox: localDelivery,
    placeholder: shown.berga ? t('Ask Berga') : undefined,
    aboveStatus,
    onSend: (...message: Parameters<typeof quote.sendWithQuote>) => {
      moveNoticeSeen(moveKey(teamId ?? undefined, shown.sessionId))

      return quote.sendWithQuote(...message)
    },
    onLocalCommand: followUp,
    onStop: stopActive,
    onSendFirstQueued: sendFirstQueued,
    autoFocus: focusComposerOnOpen,
    runtimeState: shown.runtimeState,
    queueWhileAwaitingApproval: canQueuePastApproval(shown.approvalCards),
    readOnly: shown.readOnly,
    readOnlyNotice,
    queued,
    activitySource: shown.activitySource,
    slackThread: shown.slackThread,
    credentialSelector: visibleConversationCredentialSelector,
    runtimeControl,
    agentMenu,
    modelSession,
    videoDestination: shown.botTopicOf ? ('topic' as const) : ('turn' as const),
    modelLocked:
      shown.botTopicOf && !topicRepick
        ? t('This topic keeps the model it was started with.')
        : undefined,
    bypassControl,
    pendingSeed: prompt.seed,
    onSeedConsumed: prompt.consumed,
    dropRegisterRef: conversationDropRef,
    draftKey: composerDraftKey(teamId, c.composerDraftId ?? shown.sessionId),
    conversationLabel: shown.berga ? t('Berga') : topicName || shown.title || t('New conversation'),
    voiceVisible: c.visible && !c.homeShown,
    onOpenConversation: () => void c.openConversation(shown.sessionId, shown.title),
    mentionScope: teamId
      ? {
          teamId,
          sessionId: inviteSessionId,
          berga: shown.berga && !shown.foreign && !shown.readOnly,
        }
      : undefined,
    imageScope,
    ...speakerBox,
  }
  const castBox = useCastComposer(composerProps)

  return (
    <div className="flex min-h-0 flex-1">
      {!shown && (
        <ConversationPlaceholder
          key={c.openingConversation?.sessionId}
          unavailable={c.openingConversation?.unavailable === true}
          kept={c.openingConversation?.kept}
          onNewChat={c.startNewChat}
        />
      )}
      <AuthorizationActionContext.Provider value={authorizationContextValue}>
        <div
          className={clsx(
            'relative grid min-h-0 flex-1 grid-cols-1 grid-rows-[1fr_auto]',
            !shown && 'hidden',
          )}
        >
          {/* Keep the transcript above the composer as its height changes. */}
          <div className="col-start-1 row-start-1 flex min-h-0 flex-col overflow-hidden">
            <ConnectCardContext.Provider value={connectCardValue}>
              <TurnSwitchAgentContext.Provider value={turnSwitch}>
                <ConversationRefreshContext.Provider value={conversationRefresh}>
                  <VisualizePromptContext.Provider value={prompt.actions}>
                    <ChatUiTeamContext.Provider value={teamId}>
                      <CitationDraftKeyContext.Provider
                        value={
                          shown
                            ? composerDraftKey(teamId, c.composerDraftId ?? shown.sessionId)
                            : undefined
                        }
                      >
                        <ContinueReplyContext.Provider value={continuing}>
                          <RetainedConversations
                            tabs={c.tabs}
                            shown={shown}
                            visible={c.visible && c.showingConversationPage}
                            teamId={teamId}
                            isTeamAdmin={isTeamAdmin}
                            currentUrl={url}
                            composer={composer}
                            onLoadEarlier={handleLoadEarlier}
                            onMessageFeedback={handleMessageFeedback}
                            // Only show docking where a sidebar host exists.
                            onDockToSidebar={onDockToSidebar ? dockCurrentSession : undefined}
                            activePlanCanAct={activePlanCanAct}
                            onOpenNuphosLink={onOpenNuphosLink}
                            onOpenAgentSettings={onOpenAgentSettings}
                            onEditMessage={editMessage}
                            onSendPrompt={(text) => stableSendInActive(text, [])}
                            onQuote={quote.handleQuoteSelection}
                          />
                        </ContinueReplyContext.Provider>
                      </CitationDraftKeyContext.Provider>
                    </ChatUiTeamContext.Provider>
                  </VisualizePromptContext.Provider>
                </ConversationRefreshContext.Provider>
              </TurnSwitchAgentContext.Provider>
            </ConnectCardContext.Provider>
          </div>
          <div
            ref={setComposer}
            className="col-start-1 row-start-2 z-10"
            onKeyDown={quote.handleComposerKeyDown}
          >
            {shown && composerProps && (
              <ChatColumn key={shown.sessionId}>
                {c.visible && c.showingConversationPage && (
                  <ReplyAnnouncement
                    name={composerProps.conversationLabel}
                    running={Boolean(running)}
                    stop={stopAnnouncement(shown)}
                    reply={
                      latest?.role === 'assistant' &&
                      !latest.stoppedByUser &&
                      !runtimeConfirmedStop(shown.runtimeState) &&
                      !shown.error &&
                      shown.runtimeState?.phase !== 'failed' &&
                      latest.parts.some((part) => part.type === 'text' && part.text.trim())
                        ? latest.id
                        : undefined
                    }
                  />
                )}
                {import.meta.env.DEV &&
                  teamId &&
                  shown.streaming &&
                  !shown.foreign &&
                  !shown.readOnly &&
                  savedSessionId && (
                    <McpCatalogApproval teamId={teamId} sessionId={savedSessionId} />
                  )}
                {teamId && !shown.foreign && !shown.readOnly && serverHasConversation(shown) && (
                  <>
                    <McpElicitationPanel
                      teamId={teamId}
                      sessionId={shown.sessionId}
                      streaming={shown.streaming}
                    />
                    <GmailReviewPanel teamId={teamId} sessionId={shown.sessionId} />
                    <MethodProposalDock
                      teamId={teamId}
                      sessionId={shown.sessionId}
                      enabled={c.visible && c.showingConversationPage}
                      active={shown.streaming}
                    />
                  </>
                )}
                {teamId &&
                  c.visible &&
                  c.showingConversationPage &&
                  !shown.foreign &&
                  !shown.readOnly &&
                  serverHasConversation(shown) && (
                    <FollowConfirmationSlot
                      teamId={teamId}
                      sessionId={shown.sessionId}
                      streaming={shown.streaming}
                    />
                  )}
                <MexericaLiveCall tab={shown} panel={c} teamId={teamId} />
                <TurnPauseSlot
                  streamId={shown.streamId}
                  sessionId={shown.sessionId}
                  teamId={teamId}
                />
                {serverHasConversation(shown) && !shown.foreign && !shown.readOnly && (
                  <PlanFirstSlot
                    sessionId={shown.sessionId}
                    teamId={teamId}
                    streaming={shown.streaming}
                    onSend={(text) => stableSendInActive(text, [])}
                  />
                )}
                <TurnGuardNotice streamId={shown.streamId} />
                {shown.messages.length === 0 ? (
                  <DelayedPanelReveal>
                    <Composer
                      {...composerProps}
                      {...castBox}
                      executing={runtimeIsExecuting(shown.runtimeState)}
                      recall={{ retract: retractLatest, history: [] }}
                    />
                  </DelayedPanelReveal>
                ) : (
                  <Composer
                    {...composerProps}
                    {...castBox}
                    promptSuggestion={
                      shown.isBot || shown.streaming || runtimeIsExecuting(shown.runtimeState)
                        ? null
                        : shown.promptSuggestion
                    }
                    promptSuggestionId={shown.nextPrompt?.suggestionId ?? shown.messages.at(-1)?.id}
                    nextPrompt={shown.isBot ? undefined : shown.nextPrompt}
                    canStop={canStopTurn(shown)}
                    recall={{ retract: retractLatest, history }}
                  />
                )}
              </ChatColumn>
            )}
          </div>
        </div>
      </AuthorizationActionContext.Provider>
    </div>
  )
}
