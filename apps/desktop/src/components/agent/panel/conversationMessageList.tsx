// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- Keep the local attachment alongside its existing message. */
import clsx from 'clsx'
import { AlarmClock, Loader2 } from 'lucide-react'
import { Fragment, useContext, useMemo } from 'react'

import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { runtimeAllows, runtimeIsExecuting } from '../../../lib/runtimeExecution'
import { useActivityFindActive } from '../../../mexerica/activity-detail/find'
import { BergaAssistantMessage } from '../../../mexerica/berga/BergaSpeech'
import { useDrawnAround } from '../../../mexerica/berga/quiet-wakes/drawnAround'
import { useQuietWakes } from '../../../mexerica/berga/quiet-wakes/preference'
import { QuietWakeLine } from '../../../mexerica/berga/quiet-wakes/QuietWakeLine'
import { quietWakes } from '../../../mexerica/berga/quiet-wakes/quietWakes'
import { BergaScreenContext } from '../../../mexerica/berga/screen/context'
import { useBergaCorrection } from '../../../mexerica/berga/useBergaCorrection'
import { BrowserLive } from '../../../mexerica/browser-live/BrowserLive'
import { BrowserReply } from '../../../mexerica/browser-live/BrowserReply'
import { browserReplyActivity } from '../../../mexerica/browser-live/replyActivity'
import { ChatSlot } from '../../../mexerica/chat/ChatSlots'
import { UndoGate } from '../../../mexerica/chat/checkpoints'
import { InlineBackgroundWork } from '../../../mexerica/chat/InlineBackgroundWork'
import { RewindNotice } from '../../../mexerica/chat/rewind/RewindNotice'
import { RewindScope } from '../../../mexerica/chat/rewind/RewindScope'
import { ConversationDeliveryNotice } from '../../../mexerica/chat-connect/UnconfirmedMessageNotice'
import { assistantQuoteAttrs, quotableMessageAttrs } from '../../../mexerica/chat-quote/contract'
import { useRevealRequestedArtifact } from '../../../mexerica/favorite-panel/useRevealRequestedArtifact'
import { UnreadFromHere } from '../../../mexerica/mark-unread/UnreadFromHere'
import { PersonalMemoryScope } from '../../../mexerica/memory-center/PersonalMessageMemory'
import { ProofLine } from '../../../mexerica/run-proof/ProofLine'
import { StepResultNotice } from '../../../mexerica/skyberga/StepResultNotice'
import { useStepResult } from '../../../mexerica/skyberga/useStepResult'
import { LocalVideo } from '../../../mexerica/video-attachments/history'
import { useLocalVideos } from '../../../mexerica/video-attachments/useLocalVideos'
import { useReactionTarget } from '../../reactions/useReactionTarget'
import { useReportVisibleError } from '../../VisibleErrorReporter'
import {
  useOpenRequestedArtifact,
  usePublishSessionArtifacts,
} from '../artifacts/useSessionArtifacts'

import { conversationActivity } from './activity'
import { toolAnchorIds } from './chatTarget'
import {
  CardConversationContext,
  ConnectCardContext,
  OpenQuestionsContext,
} from './connectCardContext'
import { unconfirmedChatNotice } from './conversationCatchUp'
import { DecisionCardsProvider } from './DecisionCardsProvider'
import { AgentHomeAnimation } from './homeAnimation'
import { OpenQuestionCards } from './OpenQuestionCards'
import { CollapsedWorkView } from './partChrome'
import { collapseRepeatedFailures } from './repeatedFailures'
import { ReplyFooter } from './replyFooter'
import { DEFERRED_MESSAGE_STYLE } from './status'
import { TabSignInCard } from './TabSignInCard'
import { TimelineEventLine } from './TimelineEventLine'
import { placeTimelineEvents } from './timelineEvents'
import { isShownMessage } from './turnBoundaries'
import { UserMessage } from './UserMessage'
import { useSessionDesktops } from './useSessionDesktops'
import { useTransferDownloads } from './useTransferDownloads'

import type { ConversationProps } from './conversationProps'
import type { Message, Tab } from './model'
import type { WaitingCardDrawn } from './WaitingApproval'

const proposesPermission = (message: Message) =>
  message.parts.some((part) => part.type === 'tool' && part.toolName === 'propose_permission_grant')

function MessageList({
  visible,
  tab,
  teamId,
  currentUrl,
  lastMsg,
  now,
  statusLabel,
  sendingFeedback = false,
  hasEarlier,
  captureEarlierAnchor,
  onWaitingCardDrawn,
  onLoadEarlier,
  activePlanCanAct,
  onOpenNuphosLink,
  onOpenAgentSettings,
  onEditMessage,
  isTeamAdmin,
  onMessageFeedback,
  onRequestFeedbackComment,
}: Pick<
  ConversationProps,
  | 'visible'
  | 'teamId'
  | 'currentUrl'
  | 'onLoadEarlier'
  | 'activePlanCanAct'
  | 'onOpenNuphosLink'
  | 'onOpenAgentSettings'
  | 'onEditMessage'
  | 'onMessageFeedback'
> & {
  tab: Tab
  lastMsg: Message | undefined
  now: number
  sendingFeedback?: boolean
  statusLabel: string | null
  hasEarlier: boolean
  captureEarlierAnchor: () => void
  onWaitingCardDrawn: WaitingCardDrawn
  isTeamAdmin: boolean
  onRequestFeedbackComment: (messageId: string) => void
}) {
  const unconfirmed = tab.error === unconfirmedChatNotice()
  const newScreen = useContext(BergaScreenContext)

  useReportVisibleError(unconfirmed ? null : tab.error, 'agent_conversation_error')
  useSessionDesktops(tab, teamId)
  usePublishSessionArtifacts(tab.sessionId, tab.messages)
  useOpenRequestedArtifact(tab.sessionId, teamId, onOpenNuphosLink)
  useRevealRequestedArtifact({
    sessionId: tab.sessionId,
    messages: tab.messages,
    streaming: tab.streaming,
    loadingEarlier: Boolean(tab.loadingEarlier),
    hasEarlier,
    canOpen: Boolean(teamId && onOpenNuphosLink),
    loadEarlier: () => {
      captureEarlierAnchor()
      onLoadEarlier?.()
    },
  })
  const downloadsByMessage = useTransferDownloads(tab, teamId, hasEarlier)
  const stepResult = useStepResult(tab, teamId)
  const correctionFor = useBergaCorrection(teamId, tab, onOpenNuphosLink)
  const localVideos = useLocalVideos(
    tab.foreign || tab.readOnly ? undefined : teamId,
    tab.sessionId,
    tab.streaming,
  )
  // Whoever may reply may react, to any message (the rating stays the owner's).
  const reactTo = useReactionTarget(teamId, tab.sessionId, !tab.readOnly)
  const messages = useMemo(() => collapseRepeatedFailures(tab.messages), [tab.messages])
  const { autonomousReply, streamId } = tab
  const runningReply = tab.streaming
    ? autonomousReply && streamId && autonomousReply.streamId === streamId
      ? autonomousReply.messageId
      : streamId
    : undefined
  const browser = useMemo(
    () => browserReplyActivity(messages, runningReply),
    [messages, runningReply],
  )
  const viewer = useCurrentUser()?.id
  const browserScope =
    visible && viewer && teamId && !tab.foreign && !tab.readOnly && !tab.unsaved
      ? { team: teamId, session: tab.sessionId }
      : undefined
  // Off, or while searching, every background wake shows where it happened.
  const wakesOn = useQuietWakes()
  const finding = useActivityFindActive()
  const timeline = placeTimelineEvents(messages, tab.timelineEvents, hasEarlier)
  // Events newer than the moment this session was opened animate in; the ones
  // it opened with do not.
  const openedAt = tab.openedAt ?? 0
  const protectedIds = new Set(
    [...downloadsByMessage].filter(([, groups]) => groups.length > 0).map(([id]) => id),
  )

  for (const id of browser.byMessage.keys()) protectedIds.add(id)
  const boundaryIds = new Set(
    [...timeline.before].filter(([, events]) => events.length > 0).map(([id]) => id),
  )
  const drawnAround = useDrawnAround(tab, messages, {
    downloads: downloadsByMessage,
    stepResultId: stepResult?.messageId,
    videoIds: localVideos.ids,
    browserReplies: browser.byMessage,
  })
  const quiet = quietWakes(wakesOn && !finding ? messages : [], {
    running: tab.streaming || runtimeIsExecuting(tab.runtimeState),
    protectedIds: drawnAround,
    boundaryIds,
  })
  const activity = conversationActivity(
    messages,
    protectedIds,
    new Set([...boundaryIds, ...quiet.hidden]),
  )
  const renderBrowser = (m: Message) => {
    const steps = browser.byMessage.get(m.id)

    if (!steps) return null
    const current = browser.latest === m.id
    const lastBrowserStep = steps?.at(-1)
    const operation =
      current && lastBrowserStep && !browser.duplicates.has(lastBrowserStep.operation)
        ? lastBrowserStep.operation
        : undefined

    return (
      <BrowserReply
        key={JSON.stringify([viewer, teamId, tab.sessionId, m.id])}
        scope={browser.previewBlocked ? undefined : browserScope}
        steps={steps}
        operation={operation}
        active={
          visible === true &&
          current &&
          !tab.error &&
          tab.runtimeState?.state !== 'disconnected' &&
          (runtimeIsExecuting(tab.runtimeState) ||
            tab.streaming ||
            lastBrowserStep?.state === 'approval')
        }
      />
    )
  }

  const renderAssistant = (
    m: Message,
    isLast: boolean,
    isStreamingMessage: boolean,
    prevCreatedAt?: number,
    history = false,
  ) => (
    <div
      key={m.id}
      data-message-id={m.id}
      {...assistantQuoteAttrs(m.id, tab, m.metadata?.sender.displayName, t('Assistant'))}
      className="transition-shadow"
      style={isLast ? undefined : DEFERRED_MESSAGE_STYLE}
    >
      {!history && <UnreadFromHere sessionId={tab.sessionId} messageId={m.id} />}
      {m.turnOrigin === 'autonomous' && !activity.before.has(m.id) && (
        <div className="mb-4 flex items-center gap-2 text-[11.5px] text-tertiary">
          <AlarmClock className="h-3.5 w-3.5" />
          <span className="whitespace-nowrap">{t('Resumed automatically')}</span>
          <div className="h-px flex-1 bg-line-control/60" />
        </div>
      )}
      <BergaAssistantMessage
        tab={tab}
        message={m}
        activityHistory={history}
        teamId={teamId}
        sessionId={tab.sessionId}
        currentUrl={currentUrl}
        streaming={isStreamingMessage}
        now={isStreamingMessage ? now : 0}
        downloadGroups={downloadsByMessage.get(m.id)}
        prevCreatedAt={m.turnOrigin === 'autonomous' ? undefined : prevCreatedAt}
        isLatestReply={isLast}
        activePlanCanAct={activePlanCanAct ?? null}
        canReplyToQuestions={!tab.readOnly}
        // Only a permission proposal reads it, so a turn starting or ending redraws no other reply.
        canActOnPlans={
          proposesPermission(m) &&
          (runtimeAllows(tab.runtimeState, 'send') || runtimeAllows(tab.runtimeState, 'reply')) &&
          !tab.readOnly
        }
        isTeamAdmin={isTeamAdmin}
        onOpenNuphosLink={onOpenNuphosLink}
        // Feedback is owner-only (backend 403s otherwise); read-only
        // team views get copy + time but no vote buttons.
        onMessageFeedback={tab.readOnly || tab.foreign ? undefined : onMessageFeedback}
        onRequestFeedbackComment={onRequestFeedbackComment}
        reactTo={isStreamingMessage ? undefined : reactTo}
      />
      {renderBrowser(m)}
      {!history && <ReplyFooter tab={tab} message={m} all={messages} live={isStreamingMessage} />}
      {/* A quiet wake folds only with a receipt of reads, which its opened line still shows. */}
      {history && quiet.hidden.has(m.id) && <ProofLine tab={tab} message={m} />}
      <RewindNotice messageId={m.id} />
    </div>
  )

  const renderUser = (m: Message, style: typeof DEFERRED_MESSAGE_STYLE | undefined) => (
    <div
      key={m.id}
      data-message-id={m.id}
      {...quotableMessageAttrs(m.id, m.metadata?.sender.displayName || t('You'))}
      // A new turn: the room goes above it.
      className={clsx(!newScreen && 'mt-4', 'transition-shadow first:mt-0')}
      style={style}
    >
      <UserMessage
        message={m}
        correction={correctionFor(m)}
        teamId={teamId}
        onOpenNuphosLink={onOpenNuphosLink}
        onEdit={onEditMessage?.allowed(m) ? onEditMessage.edit : undefined}
        reactTo={reactTo}
      />
      {localVideos.scope && localVideos.ids?.has(m.id) && (
        <LocalVideo
          key={`${localVideos.scope.owner}:${m.id}`}
          scope={localVideos.scope}
          id={m.id}
        />
      )}
    </div>
  )

  return (
    // The composer's inner padding, so messages stay inside its edges; none in Berga's new screen.
    <div className={clsx('flex flex-col', newScreen ? 'gap-3' : 'gap-4 px-3')}>
      {hasEarlier && (
        <div
          // Read by SessionFindBar: part of the conversation is not in the DOM.
          data-earlier-messages
          className={clsx(
            'flex items-center justify-center py-1 text-[11.5px] text-tertiary',
            // A search result reads them from further down: it says so there too.
            tab.loadingEarlier && 'pointer-events-none sticky top-0 z-10',
          )}
        >
          {tab.loadingEarlier ? (
            <span className="flex items-center gap-2 rounded-full bg-agentCanvas px-2">
              <Loader2 className="h-3 w-3 animate-spin" />
              {t('Loading earlier messages…')}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                captureEarlierAnchor()
                onLoadEarlier?.()
              }}
              className="hover:text-main transition-colors"
            >
              {t('Load earlier messages')}
            </button>
          )}
        </div>
      )}
      {messages.length === 0 && !tab.berga ? (
        <div className="flex min-h-[30vh] items-end">
          <AgentHomeAnimation />
        </div>
      ) : (
        messages.map((m, mi) => {
          if (activity.hidden.has(m.id) || !isShownMessage(m)) return null
          if (quiet.hidden.has(m.id) && !quiet.groups.has(m.id)) return null
          const isLast = m.id === lastMsg?.id
          // Turn start for the "Worked for Xs" fold: the preceding user
          // message's persisted time.
          const prevCreatedAt = messages[mi - 1]?.createdAt
          // Only the last message can be streaming, and only a running tool
          // reads `now` — so historical messages get a frozen `now`, keeping
          // their memoized render stable across the 1s streaming tick.
          const isStreamingMessage = runtimeIsExecuting(tab.runtimeState) && isLast
          // Defer paint on everything but the last message (see
          // DEFERRED_MESSAGE_STYLE) so a growing/streaming tail stays live.
          const wrapperStyle = isLast ? undefined : DEFERRED_MESSAGE_STYLE

          const group = quiet.groups.get(m.id)
          const message = group ? (
            <QuietWakeLine group={group}>
              {(entry) =>
                entry.role === 'user'
                  ? renderUser(entry, wrapperStyle)
                  : renderAssistant(entry, false, false, undefined, true)
              }
            </QuietWakeLine>
          ) : m.role === 'user' ? (
            renderUser(m, wrapperStyle)
          ) : (
            renderAssistant(m, isLast, isStreamingMessage, prevCreatedAt)
          )

          return (
            <Fragment key={activity.before.get(m.id)?.[0].id ?? m.id}>
              {timeline.before.get(m.id)?.map((event) => (
                <TimelineEventLine
                  key={`${event.at}-${event.text}`}
                  event={event}
                  reveal={Date.parse(event.at) > openedAt}
                  teamId={teamId}
                  onOpenNuphosLink={onOpenNuphosLink}
                />
              ))}
              {activity.before.has(m.id) && (
                <CollapsedWorkView
                  seconds={null}
                  label={t('Activity')}
                  messageIds={activity.before.get(m.id)?.map((entry) => entry.id)}
                  toolCallIds={toolAnchorIds(
                    activity.before.get(m.id)?.flatMap((entry) => entry.parts) ?? [],
                  )}
                >
                  {() =>
                    activity.before
                      .get(m.id)
                      ?.map((entry) => renderAssistant(entry, false, false, undefined, true))
                  }
                </CollapsedWorkView>
              )}
              {message}
              {stepResult?.messageId === m.id && <StepResultNotice result={stepResult} />}
            </Fragment>
          )
        })
      )}
      {timeline.trailing.map((event) => (
        <TimelineEventLine
          key={`${event.at}-${event.text}`}
          event={event}
          reveal={Date.parse(event.at) > openedAt}
          teamId={teamId}
          onOpenNuphosLink={onOpenNuphosLink}
        />
      ))}
      {browserScope && browser.legacyBrowser !== 'hidden' && (
        <BrowserLive
          key={JSON.stringify([viewer, teamId, tab.sessionId])}
          {...browserScope}
          legacyOnly
          pausedOnly={browser.previewBlocked || browser.legacyBrowser === 'paused'}
          hidePreview={
            browser.legacyBrowser !== 'preview' ||
            Boolean(tab.error) ||
            tab.runtimeState?.state === 'disconnected'
          }
          onDrawn={onWaitingCardDrawn}
        />
      )}
      <OpenQuestionCards tab={tab} now={now} onWaitingCardDrawn={onWaitingCardDrawn} />
      <InlineBackgroundWork
        tab={tab}
        teamId={teamId}
        statusLabel={statusLabel}
        sendingFeedback={sendingFeedback}
        now={now}
        onOpenNuphosLink={onOpenNuphosLink}
      />
      <TabSignInCard
        tab={tab}
        teamId={teamId}
        statusLabel={statusLabel}
        isTeamAdmin={isTeamAdmin}
        onOpenAgentSettings={onOpenAgentSettings}
      />
      <ConversationDeliveryNotice sessionId={tab.sessionId} error={tab.error} />
      <ChatSlot at="line" />
      <div className="h-px" />
    </div>
  )
}

/** The transcript; each choice card reads its answer from the replies after it. */
export function ConversationMessageList(props: Parameters<typeof MessageList>[0]) {
  const { teamId, isTeamAdmin } = props
  const { sessionId, title: name } = props.tab
  const open = useContext(ConnectCardContext)?.openQuestions
  const newScreen = useContext(BergaScreenContext) && Boolean(props.tab.berga)
  const conversation = useMemo(
    () => (teamId && sessionId ? { teamId, sessionId, name, isTeamAdmin } : null),
    [teamId, sessionId, name, isTeamAdmin],
  )

  return (
    <BergaScreenContext.Provider value={newScreen}>
      <DecisionCardsProvider tab={props.tab}>
        <CardConversationContext.Provider value={conversation}>
          <RewindScope tab={props.tab} teamId={teamId}>
            <OpenQuestionsContext.Provider value={open?.length ? open : undefined}>
              <PersonalMemoryScope tab={props.tab} teamId={teamId}>
                <UndoGate teamId={teamId} tab={props.tab} list={<MessageList {...props} />} />
              </PersonalMemoryScope>
            </OpenQuestionsContext.Provider>
          </RewindScope>
        </CardConversationContext.Provider>
      </DecisionCardsProvider>
    </BergaScreenContext.Provider>
  )
}
