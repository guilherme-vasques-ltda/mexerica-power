// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { useAgentSessions } from '../sidebar/agentSessions'
import { api } from '../../api'
import { useStableCallback } from '../../hooks/useStableCallback'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { runtimeStateOf, subscribeRuntimeStates } from '../../lib/agentRuntimeStates'
import { unsavedChanges } from '../../lib/unsavedChanges'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { useChannelPluginPlans } from '../../mexerica/plugins/chatPlanRows'

import { useBotChatFailure } from '../../mexerica/turn-failure/useBotChatFailure'
import { BotWhatsappPane } from '../../mexerica/whatsapp/WhatsappPane'
import { makeAttachmentTurn } from '../agent/panel/attachments'
import { ChatColumn } from '../agent/panel/ChatColumn'
import { Composer } from '../agent/panel/Composer'
import { composerDraftKey } from '../agent/panel/composerDrafts'
import { FileDropZone } from '../agent/panel/FileDropZone'
import { useConversationRead } from '../agent/panel/useConversationRead'
import {
  VisualizePromptContext,
  useLocalPromptSeed,
} from '../agent/visualize/visualizePromptContext'
import { HeaderEdge } from '../ui/header-edge'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import { botOfChannel, ownsBot } from './botChannel'
import { BotDetailsPanel } from './BotDetails'
import { ChannelEmptyState } from './ChannelEmptyState'
import { ChannelGuidePanel } from './ChannelGuidePanel'
import { ChannelMessages } from './ChannelMessages'
import { ReplyingBanner } from './channelParts'
import { consumeChannelSeed, useChannelSeed } from './channelSeed'
import { ChannelTitlebar } from './ChannelTitlebar'
import { GroupBotDetails } from './GroupBotDetails'
import { OnboardingConnectorActions } from './OnboardingConnectorActions'
import { sendingPost, stillSending } from './sendingPosts'
import { toolApprovalRows } from './toolApprovalRows'
import { useBotChatCards } from './useBotChatCards'
import { useBotChatQuestions } from './useBotChatQuestions'
import { useBotComposerControls } from './useBotComposerControls'
import { useBotDesktops } from './useBotDesktops'
import { useBotTaskEntry } from './useBotTaskEntry'
import { useChannel } from './useChannel'
import { useNamedBot } from './useNamedBot'
import { useStickToBottom } from './useStickToBottom'

import type { TimelineRow } from './ChannelMessages'
import type { AgentMessageReply, AgentPersistedMessage, AgentTimelineEvent } from '../../api'
import type { UserInfo } from '../../types'
import type { ComposerSend } from '../agent/panel/composerMentionChips'
import type { AgentPromptSeed } from '../agent/panel/model'
import type { ReactNode } from 'react'

const EMPTY_MESSAGES: AgentPersistedMessage[] = []
const EMPTY_EVENTS: AgentTimelineEvent[] = []
const EMPTY_ROWS: TimelineRow[] = []

export function ChannelPane({
  teamId,
  channelId,
  user,
  dockOpen,
  visible = true,
  grip,
  titlebarLeading,
  titlebarClassName,
  onOpenSession,
  onOpenTask,
  onOpenNuphosLink,
  onOpenAgentSettings,
}: {
  teamId: string
  channelId: string
  user: UserInfo
  dockOpen: boolean
  visible?: boolean
  grip?: ReactNode
  titlebarLeading?: ReactNode
  titlebarClassName?: string
  onOpenSession: (sessionId: string) => void
  onOpenTask?: (sessionId: string) => void
  onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
  /** Opens the settings where the team's computers and their agents are kept. */
  onOpenAgentSettings?: () => void
}) {
  const { detail, chat, agents, refresh } = useChannel(teamId, channelId)

  const paneId = usePaneId()
  const { tabId } = useWorkspaceTab()
  const guideId = useId()
  const [selected, setSelected] = useState<'chat' | 'guide'>('chat')
  const canShowGuide =
    detail?.guideAvailable ??
    (detail?.kind === 'channel' && !detail.external && !botOfChannel(detail))
  const guideOpen = canShowGuide && selected === 'guide'
  const chatVisible = visible && !guideOpen
  const noDrop = useRef(null)

  function selectSurface(next: 'chat' | 'guide') {
    if (guideOpen && next === 'chat')
      unsavedChanges.leave(
        () => {
          setSelected(next)
          document.getElementById(`${guideId}-chat-tab`)?.focus()
        },
        (entry) => entry.id === guideId,
      )
    else setSelected(next)
  }

  useConversationRead(channelId, chatVisible)
  const [restore, setRestore] = useState<AgentPromptSeed | null>(null)
  const unsent = useRef<{ key: string; id: string } | null>(null)
  const [sending, setSending] = useState<AgentPersistedMessage[]>([])
  const [replying, setReplying] = useState<AgentMessageReply | null>(null)
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dropRef = useRef<((dt: DataTransfer) => void) | null>(null)
  const title = chat ? chat.title || t('New Group Chat') : ''
  const bot = botOfChannel(chat)
  const [named, openBot] = useNamedBot(bot)
  const paneBot = bot ?? named?.bot
  const botState = useSyncExternalStore(subscribeRuntimeStates, () => runtimeStateOf(bot))
  const preparingFirstReply = runtimeTurnActive(botState)
  const botOwned = ownsBot(teamId, bot, user.id, detail && agents)
  const lent = { manage: onOpenAgentSettings, agents, id: channelId }
  const controls = useBotComposerControls([teamId, bot, botOwned, user, refresh, lent], openBot)
  // An agent's visualizations and follow-up chips seed this chat's composer.
  // So does a page that opens this chat to ask something, such as a dashboard panel.
  const asked = useChannelSeed(channelId)
  const prompt = useLocalPromptSeed(
    restore ?? asked,
    () => (restore ? setRestore(null) : consumeChannelSeed(channelId)),
    Boolean(detail && !detail.readOnly),
    JSON.stringify([teamId, channelId]),
  )
  const { canOpenTask, earlier } = useBotTaskEntry(teamId, bot, botOwned)

  useBotDesktops(teamId, channelId, bot, botState, botOwned)
  const stored = detail?.messages ?? EMPTY_MESSAGES
  const pending = stillSending(stored, sending)

  if (pending !== sending) setSending(pending)
  const messages = useMemo(
    () => (pending.length === 0 ? stored : [...stored, ...pending]),
    [stored, pending],
  )
  const stickToBottom = useStickToBottom(scrollRef, composer)
  const questions = useBotChatQuestions(
    teamId,
    bot,
    botOwned,
    detail?.questionsBotId ?? bot,
    onOpenSession,
    !messages.length,
  )
  const listedBot = useAgentSessions(teamId).data?.find((session) => session.sessionId === bot)
  const approvals = toolApprovalRows(teamId, bot, botOwned, botState, listedBot?.approvalCards)
  const cards = useBotChatCards(teamId, channelId, bot, canOpenTask, onOpenNuphosLink)
  const events = detail?.timelineEvents ?? EMPTY_EVENTS
  const extraRows = useMemo(
    () =>
      questions.rows.length === 0 && approvals.length === 0 && cards.length === 0
        ? EMPTY_ROWS
        : [...questions.rows, ...approvals, ...cards],
    [questions.rows, approvals, cards],
  )

  function focusComposer() {
    requestAnimationFrame(() =>
      composer?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus(),
    )
  }

  const handleReply = useStableCallback((reply: AgentMessageReply) => {
    setReplying(reply)
    focusComposer()
  })
  const send: ComposerSend = (text, filePaths, mentions, options) => {
    if (!chatVisible) return false
    void postDraft(text, filePaths, mentions, options)

    return true
  }

  async function postDraft(...[text, paths, mentions, options]: Parameters<ComposerSend>) {
    if (!text.trim() && paths.length === 0) return
    const reply = replying ?? undefined
    const key = [reply?.id, text, ...paths].join('\n')
    const id = unsent.current?.key === key ? unsent.current.id : crypto.randomUUID()
    const files = paths.length
      ? makeAttachmentTurn(text, paths, teamId, { previews: options?.imageThumbs })
      : null

    unsent.current = { key, id }
    stickToBottom()
    setReplying(null)
    setSending((posts) => [
      ...posts,
      sendingPost(id, text, user, files?.optimisticPart(), mentions, reply),
    ])
    try {
      const upload = files ? (await files.runUpload()).groupId : undefined

      await api.agentPostChannelMessage(
        channelId,
        teamId,
        text,
        id,
        upload,
        mentions?.map((mention) => mention.id),
        reply?.id,
      )
    } catch (error) {
      setSending((posts) => posts.filter((post) => post.id !== id))
      toast.apiError(t('Could not send the message'), error)
      setRestore({ text, filePaths: paths, nonce: Date.now() })
      setReplying(reply ?? null)

      return
    }
    unsent.current = null
    refresh()
  }

  // Mexerica: a message the Bot could not answer says why, with Try again (mexerica/turn-failure).
  const failure = useBotChatFailure(
    botState,
    messages,
    user.id,
    detail && !detail.readOnly ? (text) => void postDraft(text, []) : undefined,
  )
  // Mexerica: a sent plugin plan is a line of the chat; one waiting for confirmation stays below.
  const pluginPlans = useChannelPluginPlans(
    {
      teamId,
      sessionId: channelId,
      botId: bot ?? '',
      visible: chatVisible,
      responseRevision: `${messages.length}:${messages.at(-1)?.id ?? ''}`,
    },
    Boolean(bot && botOwned && detail && !detail.readOnly),
  )
  const timelineRows = useMemo(
    () =>
      failure.length === 0 && pluginPlans.rows.length === 0
        ? extraRows
        : [...extraRows, ...failure, ...pluginPlans.rows],
    [extraRows, failure, pluginPlans.rows],
  )

  return (
    <FileDropZone
      target={guideOpen ? noDrop : dropRef}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <ChannelTitlebar
        teamId={teamId}
        channelId={channelId}
        user={user}
        channel={{ detail, chat, agents, refresh }}
        title={title}
        bot={bot}
        visible={visible}
        dockOpen={dockOpen}
        grip={grip}
        leading={titlebarLeading}
        className={titlebarClassName}
        navigation={
          canShowGuide && (
            <div
              role="tablist"
              aria-label={t('Channel')}
              className="titlebar-no-drag flex items-center gap-1"
              onKeyDown={(event) => {
                if (
                  event.key !== 'ArrowLeft' &&
                  event.key !== 'ArrowRight' &&
                  event.key !== 'Home' &&
                  event.key !== 'End'
                )
                  return
                event.preventDefault()
                const next =
                  event.key === 'Home'
                    ? 'chat'
                    : event.key === 'End'
                      ? 'guide'
                      : guideOpen
                        ? 'chat'
                        : 'guide'

                selectSurface(next)
                if (!guideOpen || next === 'guide')
                  document.getElementById(`${guideId}-${next}-tab`)?.focus()
              }}
            >
              {(['chat', 'guide'] as const).map((surface) => {
                const active = guideOpen === (surface === 'guide')

                return (
                  <Button
                    key={surface}
                    id={`${guideId}-${surface}-tab`}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    aria-controls={`${guideId}-${surface}`}
                    tabIndex={active ? 0 : -1}
                    variant={active ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => selectSurface(surface)}
                  >
                    {surface === 'chat' ? t('Chat') : t('Guide')}
                  </Button>
                )
              })}
            </div>
          )
        }
        scrollRef={scrollRef}
        onOpenTask={canOpenTask ? (onOpenTask ?? onOpenSession) : undefined}
        onOpenNuphosLink={onOpenNuphosLink}
        onOpenComputers={onOpenAgentSettings}
      />
      <HeaderEdge className="relative flex min-h-0 flex-1">
        {canShowGuide && (
          <div
            id={`${guideId}-guide`}
            role="tabpanel"
            aria-labelledby={`${guideId}-guide-tab`}
            className={guideOpen ? 'flex min-h-0 min-w-0 flex-1' : 'hidden'}
          >
            {guideOpen && (
              <ChannelGuidePanel
                key={JSON.stringify([user.id, teamId, channelId])}
                userId={user.id}
                id={guideId}
                {...{ teamId, channelId, paneId, tabId, visible }}
              />
            )}
          </div>
        )}
        <div
          id={canShowGuide ? `${guideId}-chat` : undefined}
          role={canShowGuide ? 'tabpanel' : undefined}
          aria-labelledby={canShowGuide ? `${guideId}-chat-tab` : undefined}
          inert={!chatVisible}
          className={guideOpen ? 'hidden' : 'flex min-h-0 min-w-0 flex-1 flex-col'}
        >
          <div
            ref={scrollRef}
            className="min-h-0 flex-1 overflow-y-auto scrollbar-thin pt-8 selectable"
          >
            {/* The column: one box, so its height says when anything below grows, and
            the one width every row takes, the composer's own. */}
            <ChatColumn>
              {/* A Bot already writing its first message needs no introduction. */}
              {detail && messages.length === 0 && !preparingFirstReply && (
                <ChannelEmptyState
                  faces={detail.faces}
                  title={title}
                  bot={Boolean(bot)}
                  banner={questions.banner}
                  onOpenEarlier={
                    earlier && bot ? () => (onOpenTask ?? onOpenSession)(bot) : undefined
                  }
                />
              )}
              {detail && (
                <VisualizePromptContext.Provider value={prompt.actions}>
                  <ChannelMessages
                    messages={messages}
                    events={events}
                    agents={agents}
                    viewerId={user.id}
                    teamId={teamId}
                    onOpenBot={openBot}
                    onOpenNuphosLink={onOpenNuphosLink}
                    channelId={channelId}
                    extraRows={timelineRows}
                    onReply={detail.readOnly ? undefined : handleReply}
                  />
                </VisualizePromptContext.Provider>
              )}
              {pluginPlans.pinned}
            </ChatColumn>
          </div>
          <ChatColumn className="@container">
            {/* Inset the composer past the faces on both sides once the column is wide enough. */}
            <div
              ref={setComposer}
              className="relative px-0 @[480px]:px-[2.375rem]"
              onKeyDown={(event) => {
                if (event.key === 'Escape' && replying && !event.defaultPrevented) setReplying(null)
              }}
            >
              <Composer
                aboveStatus={
                  replying ? (
                    <ReplyingBanner reply={replying} onCancel={setReplying} />
                  ) : (
                    bot &&
                    botOwned && <OnboardingConnectorActions {...{ teamId, channelId, bot, send }} />
                  )
                }
                onSend={send}
                onStop={() => {}}
                readOnly={detail?.readOnly === true}
                pendingSeed={prompt.seed}
                onSeedConsumed={prompt.consumed}
                draftKey={composerDraftKey(teamId, channelId)}
                dropRegisterRef={dropRef}
                mentionScope={{
                  teamId,
                  sessionId: channelId,
                  only: { agents, selfId: user.id },
                }}
                placeholder={t('Message {name}', { name: title })}
                runtimeControl={controls.runtimeControl}
              />
            </div>
          </ChatColumn>
        </div>
        {paneBot && (
          <BotWhatsappPane
            teamId={teamId}
            bot={paneBot}
            owned={bot ? botOwned : ownsBot(teamId, named?.bot, user.id, agents)}
            runtime={paneBot === bot ? controls.runtime : undefined}
          />
        )}
        {bot && (
          <BotDetailsPanel
            teamId={teamId}
            bot={bot}
            title={title}
            agents={agents}
            loading={!detail}
            owned={botOwned}
            botState={botState}
            onOpenTask={canOpenTask ? (onOpenTask ?? onOpenSession) : undefined}
            onEdited={refresh}
            onOpenSession={onOpenSession}
            onOpenLink={onOpenNuphosLink}
            onEditTrigger={(text) => setRestore({ text, nonce: Date.now() })}
            credentials={questions.credentials}
            runtime={controls.runtime}
          />
        )}
        {!bot && (
          <GroupBotDetails
            {...{ teamId, user, agents, refresh, named, onOpenSession, onOpenTask }}
            onOpenLink={onOpenNuphosLink}
          />
        )}
      </HeaderEdge>
    </FileDropZone>
  )
}
