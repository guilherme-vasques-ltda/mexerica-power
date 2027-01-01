// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../../lib/appRoutes'
import { useChatSwitchShown } from '../../../lib/chatSwitchTiming'
import { BergaInlineProposals } from '../../../mexerica/berga/BergaInlineProposals'
import { SkillProposals } from '../../../mexerica/skill-approval/SkillProposals'
import { CouncilConversation } from '../../../mexerica/berga/council/CouncilConversation'
import { BergaVisualGuide } from '../../../mexerica/berga/BergaVisualGuide'
import { BergaScreenContext } from '../../../mexerica/berga/screen/context'
import { ConversationQuoteScope } from '../../../mexerica/chat-quote/ConversationQuoteScope'
import { BergaWelcome } from '../../../mexerica/berga/Welcome'
import { ChatFollowUps } from '../../../mexerica/mail/ChatFollowUps'
import { DirectBotPluginPlans } from '../../../mexerica/plugins/ChatPlans'
import { HistoryExcerpt } from '../../../mexerica/search/HistoryExcerpt'
import { SpecialistChoice } from '../../../mexerica/specialist-choice/SpecialistChoice'
import { useSearchHistory } from '../../../mexerica/search/historyPage'

import { ChatColumn } from './ChatColumn'
import { useComposerOverlay } from './composerOverlay'
import { FeedbackCommentDialog } from './conversationBanners'
import { isOwnMessage } from './conversationFollow'
import { ConversationMessageList } from './conversationMessageList'
import { DockToSidebar } from './DockToSidebar'
import {
  hasRunningToolFor,
  lastStreamTokenFor,
  localCommandToolTokenFor,
} from './conversationStreamTokens'
import { JumpToLatestButton } from './JumpToLatestButton'
import { computeStatus } from './status'
import { isShownMessage } from './turnBoundaries'
import { TurnRail } from './TurnRail'
import { useConversationRead } from './useConversationRead'
import { useConversationScroll } from './useConversationScroll'
import { useJumpToLatest } from './useJumpToLatest'
import { useTranscriptPageKeys } from './useTranscriptPageKeys'

import type { ConversationProps } from './conversationProps'

const sessionHref = (teamId: string, agentSessionId: string) =>
  pageLocationForNavigation(
    emptyNavigation({ kind: 'team', teamId }, 'team.agent', { agentSessionId }),
  ).href

export function Conversation({
  tab,
  teamId,
  currentUrl,
  composer = null,
  visible = true,
  onDockToSidebar,
  activePlanCanAct,
  onOpenNuphosLink,
  onOpenAgentSettings,
  onEditMessage,
  onSendPrompt,
  isTeamAdmin = false,
  onLoadEarlier,
  onMessageFeedback,
  onQuote,
}: ConversationProps) {
  const history = useSearchHistory(tab, teamId)
  const ref = useRef<HTMLDivElement>(null)
  const shouldFollowRef = useRef(true)
  const unseenNewContentRef = useRef(false)
  const autoScrollUntilRef = useRef(0)
  const userScrollIntentVersionRef = useRef(0)
  const userLockedScrollRef = useRef(false)
  const touchStartYRef = useRef<number | null>(null)
  const [feedbackCommentFor, setFeedbackCommentFor] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const lastMsg = tab.messages.findLast(isShownMessage)
  const currentUserId = useCurrentUser()?.id
  const lastMsgIsOwn = isOwnMessage(lastMsg, currentUserId, tab.foreign)
  const jump = useJumpToLatest(tab.messages, lastMsg?.id)
  const room = useComposerOverlay(composer)

  useLayoutEffect(() => {
    const el = ref.current

    if (el && shouldFollowRef.current && !userLockedScrollRef.current)
      el.scrollTop = el.scrollHeight
  }, [room])
  const localCommandToolToken = useMemo(() => localCommandToolTokenFor(lastMsg), [lastMsg])
  const hasRunningTool = useMemo(() => hasRunningToolFor(lastMsg), [lastMsg])
  const lastStreamToken = useMemo(() => lastStreamTokenFor(lastMsg), [lastMsg])
  const status = computeStatus(tab, lastMsg)
  const statusLabel = status?.label ?? null
  const sendingFeedback =
    !statusLabel &&
    tab.streaming &&
    lastMsg?.role === 'user' &&
    !tab.readOnly &&
    !tab.foreign &&
    !tab.error &&
    !tab.agentSetupRequired
  const displayStatusLabel = statusLabel ?? (sendingFeedback ? t('Sending…') : null)
  const {
    hasEarlier,
    scrollToBottom,
    captureEarlierAnchor,
    followLatestOrMarkUnseen,
    handleScroll,
    handleWheel,
    handleTouchStart,
    handleTouchMove,
    handleUserScrollIntent,
    lockScrollToHistory,
  } = useConversationScroll({
    tab,
    lastMsg,
    lastMsgIsOwn,
    lastStreamToken,
    localCommandToolToken,
    statusLabel: displayStatusLabel,
    onLoadEarlier: history ? undefined : onLoadEarlier,
    ref,
    shouldFollowRef,
    unseenNewContentRef,
    autoScrollUntilRef,
    userScrollIntentVersionRef,
    userLockedScrollRef,
    touchStartYRef,
    setShowJumpToLatest: jump.setShow,
  })

  useConversationRead(tab.sessionId, visible)
  useChatSwitchShown(tab.sessionId, 'task', visible)
  useTranscriptPageKeys(ref, lockScrollToHistory, handleUserScrollIntent)

  useEffect(() => {
    if (!hasRunningTool) return
    const tick = () => setNow(Date.now())
    const first = window.setTimeout(tick)
    const interval = window.setInterval(tick, 1000)

    return () => {
      window.clearTimeout(first)
      window.clearInterval(interval)
    }
  }, [hasRunningTool])

  const hasHeaderOverlay = Boolean(onDockToSidebar)
  // Berga's new screen: a chat shorter than the pane sits by the box, not at the top.
  const byTheBox = useContext(BergaScreenContext) && tab.messages.length > 0
  const responseRevision = `${String(tab.messages.length)}:${lastMsg?.id ?? ''}:${String(tab.streaming)}`
  const showAddons = visible && !tab.foreign && !tab.readOnly && !tab.unsaved
  const berga =
    tab.berga && showAddons && teamId && currentUserId ? { teamId, userId: currentUserId } : null

  return (
    <div className="relative flex-1 min-h-0">
      {hasHeaderOverlay && <DockToSidebar onDock={onDockToSidebar} />}
      <div
        ref={ref}
        data-quote-scroll-root=""
        data-private-area=""
        tabIndex={-1}
        onScroll={handleScroll}
        onWheel={handleWheel}
        onPointerDown={handleUserScrollIntent}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        className={clsx(
          'h-full overflow-auto scrollbar-thin selectable',
          hasHeaderOverlay ? 'pt-16' : 'pt-4',
        )}
        style={{ paddingBottom: `calc(1rem + ${String(room)}px)` }}
      >
        <ConversationQuoteScope
          root={ref}
          teamId={teamId}
          onBeforeJump={lockScrollToHistory}
          {...{
            tab,
            visible,
            hasEarlier,
            onLoadEarlier,
            onQuote,
            userId: currentUserId,
            composer,
          }}
        >
          <ChatColumn className={byTheBox ? 'flex min-h-full flex-col justify-end' : undefined}>
            {tab.berga && !tab.messages.length && !tab.streaming && <BergaWelcome />}
            {history && (
              <HistoryExcerpt
                {...{ history, tab, teamId, onOpenNuphosLink }}
                onOpen={lockScrollToHistory}
              />
            )}
            <ConversationMessageList
              visible={visible}
              tab={tab}
              teamId={teamId}
              currentUrl={currentUrl}
              lastMsg={lastMsg}
              now={now}
              statusLabel={displayStatusLabel}
              sendingFeedback={sendingFeedback}
              hasEarlier={hasEarlier && !history}
              {...{ captureEarlierAnchor, onLoadEarlier }}
              onWaitingCardDrawn={followLatestOrMarkUnseen}
              activePlanCanAct={activePlanCanAct}
              onOpenNuphosLink={onOpenNuphosLink}
              onOpenAgentSettings={onOpenAgentSettings}
              onEditMessage={onEditMessage}
              isTeamAdmin={isTeamAdmin}
              onMessageFeedback={onMessageFeedback}
              onRequestFeedbackComment={setFeedbackCommentFor}
            />
            {berga && (
              <>
                <ChatFollowUps scope={berga} tab={tab} />
                <BergaInlineProposals
                  key={`proposals:${teamId}:${tab.sessionId}`}
                  {...berga}
                  sessionId={tab.sessionId}
                  visible={visible}
                  responseRevision={responseRevision}
                  onOpenSession={
                    onOpenNuphosLink
                      ? (id) => onOpenNuphosLink(sessionHref(berga.teamId, id))
                      : undefined
                  }
                />
                <CouncilConversation {...berga} sessionId={tab.sessionId} />
                <BergaVisualGuide {...berga} visible={visible} onAskBerga={onSendPrompt} />
              </>
            )}
            <SkillProposals {...{ visible, tab, teamId, responseRevision }} />
            {showAddons && teamId && currentUserId && !tab.slackThread && (
              <SpecialistChoice
                teamId={teamId}
                userId={currentUserId}
                sessionId={tab.sessionId}
                name={tab.title}
                revision={
                  !tab.streaming && lastMsg?.role === 'assistant' && !tab.foreign && !tab.readOnly
                    ? lastMsg.id
                    : undefined
                }
                onOpen={
                  onOpenNuphosLink ? (id) => onOpenNuphosLink(sessionHref(teamId, id)) : undefined
                }
              />
            )}
            {showAddons && teamId && !tab.slackThread && (
              <DirectBotPluginPlans
                key={`${teamId}:${tab.sessionId}`}
                teamId={teamId}
                sessionId={tab.sessionId}
                visible={visible}
                responseRevision={responseRevision}
              />
            )}
          </ChatColumn>
        </ConversationQuoteScope>
      </div>
      <TurnRail
        key={JSON.stringify([teamId, currentUserId, tab.sessionId])}
        messages={tab.messages}
        scrollRef={ref}
        onBeforeJump={lockScrollToHistory}
        {...{ visible, foreign: tab.foreign, userId: currentUserId, hasEarlier }}
      />
      <JumpToLatestButton
        unseen={jump.unseen}
        visible={jump.show || !!history?.page}
        bottomOffset={room}
        onClick={() => {
          history?.dismiss()
          scrollToBottom()
        }}
      />
      {feedbackCommentFor && (
        <FeedbackCommentDialog
          onClose={() => setFeedbackCommentFor(null)}
          onSubmit={(comment) => {
            onMessageFeedback?.(tab.sessionId, feedbackCommentFor, 'down', comment)
            setFeedbackCommentFor(null)
          }}
        />
      )}
    </div>
  )
}
