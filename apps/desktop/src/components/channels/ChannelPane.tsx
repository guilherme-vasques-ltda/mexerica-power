// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { GroupQuestionsButton } from '../../mexerica/group-questions/GroupQuestionsButton'
import { asksForVideo, videoPath } from '../../../shared/mexerica/video-attachments'
import { api } from '../../api'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { SessionFindBar } from '../../app/workspace/SessionFindBar'
import { dismissBotDetails, useBotDetailsOpen } from '../../lib/botDetailsPanel'
import { runtimeStateOf, subscribeRuntimeStates } from '../../lib/agentRuntimeStates'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { ExternalBotContext } from '../../mexerica/bot-bridge/ExternalBotContext'
import { ExternalBotHint } from '../../mexerica/bot-bridge/ExternalBotHint'
import { ExternalBotPage } from '../../mexerica/bot-bridge/ExternalBotPage'
import { forgetFreshCredential, freshCredential } from '../../mexerica/bot-bridge/freshCredential'
import {
  bridgeCall,
  chooseExternalDestination,
  externalMention,
  useExternalBots,
} from '../../mexerica/bot-bridge/useExternalBots'
import { BotTopicStrip } from '../../mexerica/bot-topics/BotTopicStrip'
import { useTopicDecisionRows } from '../../mexerica/bot-topics/TopicDecisions'
import { TopicResults } from '../../mexerica/bot-topics/TopicResults'
import { useHideAgainOnChange } from '../../mexerica/broadcast-mode/privateMediaStore'
import { peopleRevision, repliedAgent, wearsChannelMark } from '../../mexerica/channels/channel'
import { mentionInComposer } from '../../mexerica/channels/mentionInComposer'
import { ChannelStart } from '../../mexerica/channels/ChannelStart'
import { ChannelSide } from '../../mexerica/channels/ChannelSide'
import { WhoAnswers } from '../../mexerica/channels/WhoAnswers'
import { useChannelSide } from '../../mexerica/channels/useChannelSide'
import { ChooseModelStart } from '../../mexerica/chat/ChooseModelStart'
import { useFollowConfirmation } from '../../mexerica/follow-confirmation/useFollowConfirmation'
import { ReplyAnnouncement } from '../../mexerica/chat/ReplyAnnouncement'
import { useBotChatStop } from '../../mexerica/chat/useBotChatStop'
import { useSidechat } from '../../mexerica/bot-topics/useSidechat'
import { BrowserLive } from '../../mexerica/browser-live/BrowserLive'
import { QuoteJumpContext, jumpToMessage } from '../../mexerica/chat-quote/jumpToMessage'
import { QuoteBanner } from '../../mexerica/chat-quote/QuoteBanner'
import { SpecialistChoice } from '../../mexerica/specialist-choice/SpecialistChoice'
import { WikiQuotePopover } from '../../mexerica/wiki/WikiQuotePopover'
import { ChatSummaryButton } from '../../mexerica/chat-summary/ChatSummaryButton'
import { ChatRewindScope } from '../../mexerica/chat/rewind/ChatRewind'
import { PanelErrorBoundary } from '../../mexerica/error-recovery/PanelErrorBoundary'
import { useBotChatPlan } from '../../mexerica/bot-plan/useBotChatPlan'
import { useRememberBotCommands } from '../../mexerica/bot-settings/useBotCommands'
import { GroupLeadPause } from '../../mexerica/group-bot-pause/GroupBotPause'
import { heldMessageRows } from '../../mexerica/held-messages/heldMessageRows'
import { useHeldMessages } from '../../mexerica/held-messages/useHeldMessages'
import { useKeptChat } from '../../mexerica/kept-chats/keptChats'
import { KeptTranscript } from '../../mexerica/kept-chats/KeptTranscript'
import { GameChat, useGames } from '../../mexerica/games/GameChat'
import { MotionChat } from '../../mexerica/motion/MotionPost'
import { useMotionDock } from '../../mexerica/motion/useMotionDock'
import { useReplySuggestions } from '../../mexerica/next-prompt/replies'
import { useReopenChatAtMark } from '../../mexerica/mark-unread/useReopenChatAtMark'
import { useMethodProposalDock } from '../../mexerica/method-proposal/useMethodProposalDock'
import { ReturnReminderTrigger } from '../../mexerica/return-reminder/ReturnReminderTrigger'
import { useAgendaSuggestion } from '../../mexerica/routine-suggestion/useAgendaSuggestion'
import { useChannelPluginPlans } from '../../mexerica/plugins/chatPlanRows'
import { IncognitoSidePanel, IncognitoToggle } from '../../mexerica/private-room/Incognito'
import {
  postChannelVideo,
  refuseVideo,
} from '../../mexerica/responses-attachments/post-channel-video'
import { usePostDrafts } from '../../mexerica/live-reply/usePostDrafts'
import { todoistDraftDestination } from '../../mexerica/todoist/draft-destination'
import { useBotChatFailure } from '../../mexerica/turn-failure/useBotChatFailure'
import { ChatTurnPauseSlot } from '../../mexerica/turn-pause/ChatTurnPauseSlot'
import { BotWhatsappPane } from '../../mexerica/whatsapp/WhatsappPane'
import { useChatWhereYouLeftOff } from '../../mexerica/where-you-left-off/ChatWhereYouLeftOff'
import { makeAttachmentTurn } from '../agent/panel/attachments'
import { JumpToLatestButton } from '../agent/panel/JumpToLatestButton'
import { ChatColumn } from '../agent/panel/ChatColumn'
import { Composer } from '../agent/panel/Composer'
import { composerDraftKey } from '../agent/panel/composerDrafts'
import { FileDropZone } from '../agent/panel/FileDropZone'
import { useConversationRead } from '../agent/panel/useConversationRead'
import {
  VisualizePromptContext,
  useLocalPromptSeed,
} from '../agent/visualize/visualizePromptContext'
import { useAgentSessions } from '../sidebar/agentSessions'
import { HeaderEdge } from '../ui/header-edge'
import { toast } from '../ui/toast'

import { botOfChannel, ownsBot } from './botChannel'
import { BotDetailsPanel } from './BotDetails'
import { ChannelEmptyState } from './ChannelEmptyState'
import { ChannelMessages } from './ChannelMessages'
import { ChannelTitlebar } from './ChannelTitlebar'
import { GroupBotDetails } from './GroupBotDetails'
import { OnboardingConnectorActions } from './OnboardingConnectorActions'
import { openChannelAtPost } from './postJump'
import { sendingPost } from './sendingPosts'
import { toolApprovalRows } from './toolApprovalRows'
import { useBotChatCards } from './useBotChatCards'
import { useBotChatQuestions } from './useBotChatQuestions'
import { useBotComposerControls } from './useBotComposerControls'
import { useBotDesktops } from './useBotDesktops'
import { useBotTaskEntry } from './useBotTaskEntry'
import { useBotChatFallback, useBotChatReconcile } from './useBotWork'
import { useChannel } from './useChannel'
import { useChannelViewSeed } from './useChannelViewSeed'
import { useNamedBot } from './useNamedBot'
import { useSendingPosts } from './useSendingPosts'
import { useStickToBottom } from './useStickToBottom'

import type { AgentMessageReply, AgentPersistedMessage, AgentTimelineEvent } from '../../api'
import type { ExternalAsk } from '../../mexerica/bot-bridge/conversationLinks'
import type { ComposerQuote, QuoteSelectionTarget } from '../../mexerica/chat-quote/contract'
import type { UserInfo } from '../../types'
import type { ComposerSend } from '../agent/panel/composerMentionChips'
import type { TimelineRow } from './ChannelMessages'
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
  incognitoForeground = true,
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
  incognitoForeground?: boolean
  grip?: ReactNode
  titlebarLeading?: ReactNode
  titlebarClassName?: string
  onOpenSession: (sessionId: string) => void
  onOpenTask?: (sessionId: string) => void
  onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
  /** Opens the settings where the team's computers and their agents are kept. */
  onOpenAgentSettings?: () => void
}) {
  const { detail, error, chat, agents, refresh } = useChannel(teamId, channelId)

  useHideAgainOnChange(user.id, teamId, channelId)
  const keptMessages = useKeptChat(teamId, channelId, { loaded: detail !== null, error, visible })
  const externalBots = useExternalBots(teamId)
  const bridgeBots = externalBots.links.filter((item) =>
    item.conversations.some((grant) => grant.channel === channelId),
  )
  const externalDirect =
    detail?.externalBotDirect ||
    chat?.externalBotDirect ||
    bridgeBots.some((bot) =>
      bot.conversations.some((grant) => grant.channel === channelId && grant.kind === 'direct'),
    )
  const virtualAgents = bridgeBots.map((bot) => ({
    id: bot.id,
    sessionId: externalMention(bot.id),
    title: bot.name,
    name: bot.name,
    ownerId: user.id,
    externalLinkId: bot.id,
  }))

  // Mexerica: the Grok connection opens as a page of the chat; a link just made opens on it.
  const [connectionPage, setConnectionPage] = useState<{ channelId: string; open: boolean }>()
  const [lastExternalAsk, setLastExternalAsk] = useState<ExternalAsk>()
  const showConnection =
    bridgeBots.length > 0 &&
    (connectionPage?.channelId === channelId
      ? connectionPage.open
      : freshCredential(channelId) !== undefined)

  useConversationRead(channelId, visible)
  useReopenChatAtMark(channelId)
  const unsent = useRef<{ key: string; id: string } | null>(null)
  const externalPending = useRef(false)
  const externalRequest = useRef<{ stamp: string; id: string } | undefined>(undefined)
  const [replying, setReplying] = useState<ComposerQuote | null>(null)
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dropRef = useRef<((dt: DataTransfer) => void) | null>(null)
  const title = chat ? chat.title || t('New Group Chat') : ''
  const bot = externalDirect ? undefined : botOfChannel(chat)
  const [named, openBot] = useNamedBot(bot)
  const findRef = useRef<{ open: () => void }>(null)
  const sideFrame = useRef<HTMLSpanElement>(null)
  const membersSide = useChannelSide(sideFrame)
  const [adding, setAdding] = useState(false)
  const namedOpen = useBotDetailsOpen(named?.bot ?? '') && named !== undefined
  // One panel at a time: an Agent's details stand in for who is in the channel.
  const side = {
    ...membersSide,
    open: membersSide.open && !namedOpen,
    setOpen: (next: boolean) => {
      if (next && named) dismissBotDetails(named.bot)
      membersSide.setOpen(next)
    },
  }
  const everyAgent = [...agents, ...virtualAgents]
  const paneBot = bot ?? named?.bot
  const botState = useSyncExternalStore(subscribeRuntimeStates, () => runtimeStateOf(bot))
  const preparingFirstReply = runtimeTurnActive(botState)
  const botOwned = ownsBot(teamId, bot, user.id, detail && agents)
  const canKeepVideo = Boolean(bot && botOwned && detail && !detail.readOnly && !externalDirect)
  const lent = { manage: onOpenAgentSettings, agents, id: channelId }
  const controls = useBotComposerControls([teamId, bot, botOwned, user, refresh, lent], openBot)
  const holdsVideo = (paths: string[]) =>
    paths.some(videoPath) && !asksForVideo(controls.runtime?.value?.provider)
  // An agent's visualizations and follow-up chips seed this chat's composer.
  // So does a page that opens this chat to ask something, such as a dashboard panel.
  // And a message that failed comes back to it, also after the chat was left.
  const { seed, consume, giveBack } = useChannelViewSeed(channelId)
  const composerScope = JSON.stringify([user.id, teamId, channelId])
  const prompt = useLocalPromptSeed(
    seed,
    () => {
      const post = seed?.unsent

      if (post) {
        unsent.current = post
        setReplying((current) => current ?? post.reply ?? null)
      }
      consume()
    },
    Boolean(detail && !detail.readOnly),
    composerScope,
  )
  const { access, canOpenTask, earlier } = useBotTaskEntry(teamId, bot, botOwned)

  useBotDesktops(teamId, channelId, bot, botState, botOwned)
  const stop = useBotChatStop({ teamId, channelId, bot, owned: botOwned, state: botState })

  useRememberBotCommands(controls.runtimeControl?.value?.id, botState?.commands)
  const stored = detail?.messages ?? EMPTY_MESSAGES
  const games = useGames(
    teamId,
    user.id,
    channelId,
    botOwned && !externalDirect ? bot : undefined,
    prompt.actions,
    visible,
  )
  const motion = useMotionDock({
    teamId,
    userId: user.id,
    channelId,
    bot: canKeepVideo ? bot : undefined,
    messages: stored,
    actions: prompt.actions,
    visible,
  })
  const { pending, ...sending } = useSendingPosts({ userId: user.id, teamId, channelId }, stored)
  const messages = useMemo(
    () => (pending.length === 0 ? stored : [...stored, ...pending]),
    [stored, pending],
  )

  useBotChatReconcile(teamId, bot, channelId, stored)
  const ownBot = botOwned ? bot : undefined
  const withDrafts = usePostDrafts(channelId, ownBot, stored, messages, agents, refresh)
  const latest = messages.at(-1)
  const { stickToBottom, jump } = useStickToBottom(scrollRef, composer, messages)
  const questions = useBotChatQuestions(
    teamId,
    bot,
    botOwned,
    detail?.questionsBotId ?? bot,
    onOpenSession,
    !messages.length,
  )
  const listedBot = useAgentSessions(teamId).data?.find((session) => session.sessionId === bot)
  const todoist =
    visible && !externalDirect && !bridgeBots.length
      ? todoistDraftDestination(teamId, user.id, detail, listedBot, agents)
      : undefined
  const approvals = toolApprovalRows(
    teamId,
    bot,
    botOwned,
    botState,
    listedBot?.approvalCards,
    listedBot?.title,
  )
  const readable = detail ? access : undefined
  const cards = useBotChatCards(
    teamId,
    channelId,
    bot,
    readable,
    onOpenNuphosLink,
    preparingFirstReply,
  )
  const topicQuestions = useTopicDecisionRows(teamId, bot && botOwned ? bot : undefined)
  const fallbackBot = useBotChatFallback(teamId, channelId, bot, detail && agents, messages)
  const events = detail?.timelineEvents ?? EMPTY_EVENTS
  const held = useHeldMessages(teamId)
  const heldRows = useMemo(
    () => heldMessageRows(teamId, held, [channelId, bot]),
    [teamId, held, channelId, bot],
  )
  const extraRows = useMemo(
    () =>
      questions.rows.length === 0 &&
      approvals.length === 0 &&
      cards.length === 0 &&
      topicQuestions.length === 0 &&
      heldRows.length === 0
        ? EMPTY_ROWS
        : [...questions.rows, ...approvals, ...cards, ...topicQuestions, ...heldRows],
    [questions.rows, approvals, cards, topicQuestions, heldRows],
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
  const handleQuoteSelection = useStableCallback((selection: QuoteSelectionTarget) => {
    setReplying({
      id: selection.messageId,
      authorName: selection.authorName || (bot && chat?.title.trim()) || t('Assistant'),
      text: selection.text,
      excerpt: true,
    })
    focusComposer()
  })
  const jumpToQuoted = useStableCallback((messageId: string) => {
    jumpToMessage(messageId, {
      scrollRoot: scrollRef.current,
      onMissing: () => openChannelAtPost(channelId, messageId),
    })
  })
  const sidechat = useSidechat({
    teamId,
    bot,
    owned: botOwned,
    channelId,
    onOpenSession,
    restore: giveBack,
  })
  // Mexerica (MEP-1539): /sidechat goes to a new topic of the Bot, never to the Bot.
  const send: ComposerSend = (text, filePaths, mentions, options) =>
    sidechat.claims(text)
      ? sidechat.send(text, filePaths)
      : sendToChat(text, filePaths, mentions, options)
  const sendToChat: ComposerSend = (text, filePaths, mentions, options) => {
    const destination = chooseExternalDestination(
      externalBots.links,
      channelId,
      (mentions ?? []).map(({ id }) => id),
    )
    let accepted: ReturnType<ComposerSend> = false

    if (holdsVideo(filePaths)) {
      accepted =
        canKeepVideo && !destination.refused && !destination.link
          ? sendVideo(text, filePaths, mentions)
          : refuseVideo()
    } else if (destination.refused || (externalDirect && !destination.link)) {
      toast.error(t('This external Bot is unavailable in this conversation.'))
    } else if (!destination.link) {
      const posted = postDraft(text, filePaths, mentions, options)

      options?.confirm?.(posted)
      accepted = true
    } else if (filePaths.length || replying || options?.mode === 'queue' || !text.trim()) {
      toast.error(t('External Bots accept directed text only.'))
    } else if (!externalPending.current) {
      accepted = sendExternal(destination.link.id, text)
    }

    return accepted
  }

  async function sendVideo(...[text, paths, mentions]: Parameters<ComposerSend>) {
    const sent = await postChannelVideo(paths, {
      chatId: channelId,
      teamId,
      text: text.trim(),
      mentions: mentions?.map(({ id }) => id),
      replyTo:
        replying?.excerpt && replying.id
          ? { messageId: replying.id, text: replying.text }
          : replying?.id,
    })

    if (sent) {
      setReplying(null)
      stickToBottom()
      refresh()
    }

    return sent
  }

  async function sendExternal(id: string, text: string) {
    const stamp = JSON.stringify([teamId, channelId, id, text])
    const request =
      externalRequest.current?.stamp === stamp ? externalRequest.current.id : crypto.randomUUID()

    externalRequest.current = { stamp, id: request }
    externalPending.current = true
    try {
      await bridgeCall(teamId, { kind: 'ask', id, channel: channelId, request, text: text.trim() })
      externalRequest.current = undefined
      setLastExternalAsk({ channel: channelId, link: id })
      stickToBottom()
      refresh()
      void externalBots.refresh()

      return true
    } catch (error) {
      toast.apiError(t('Could not send the message'), error, {
        fallback: t('Check your connection and try again.'),
      })

      return false
    } finally {
      externalPending.current = false
    }
  }

  async function postDraft(...[text, paths, mentions, options]: Parameters<ComposerSend>) {
    if (holdsVideo(paths)) {
      refuseVideo()

      return false
    }
    if (!text.trim() && paths.length === 0) return false
    const reply = replying ?? undefined
    const key = [reply?.id, text, ...paths].join('\n')
    const id = unsent.current?.key === key ? unsent.current.id : crypto.randomUUID()
    const files = paths.length
      ? makeAttachmentTurn(text, paths, teamId, { previews: options?.imageThumbs })
      : null

    unsent.current = { key, id }
    stickToBottom()
    setReplying(null)
    const post = sendingPost(id, text, user, files?.optimisticPart(), mentions, reply)

    sending.add(post)
    try {
      const upload = files ? (await files.runUpload()).groupId : undefined

      await api.agentPostChannelMessage(
        channelId,
        teamId,
        text,
        id,
        upload,
        mentions?.map((mention) => mention.id),
        reply?.excerpt && reply.id ? { messageId: reply.id, text: reply.text } : reply?.id,
      )
    } catch (error) {
      sending.drop(post)
      toast.apiError(t('Could not send the message'), error, {
        fallback: t('Check your connection and try again.'),
      })
      if (!options?.confirm)
        giveBack(text, { filePaths: paths, mentions, unsent: { key, id, reply } })
      setReplying((current) => current ?? reply ?? null)

      return false
    }
    sending.took(post)
    unsent.current = null
    refresh()

    return true
  }

  // Mexerica: a message the Bot could not answer says why, with Try again (mexerica/turn-failure).
  const failure = useBotChatFailure(
    botState,
    messages,
    user.id,
    detail && !detail.readOnly ? (text) => void postDraft(text, []) : undefined,
    stored,
    Boolean(detail),
  )
  // Mexerica: a sent plugin plan is a line of the chat; one waiting for confirmation stays below.
  const pluginPlans = useChannelPluginPlans(
    {
      teamId,
      sessionId: channelId,
      botId: bot ?? '',
      visible,
      responseRevision: `${messages.length}:${messages.at(-1)?.id ?? ''}`,
    },
    Boolean(bot && botOwned && detail && !detail.readOnly),
  )
  // Mexerica (MEX-2043): the Bot's checklist of its owner's private chat, as the server proves it theirs.
  const botPlan = useBotChatPlan(
    {
      teamId,
      channelId,
      enabled: Boolean(bot && botOwned && detail && !detail.readOnly),
      turnActive: preparingFirstReply,
    },
    messages,
  )
  // Mexerica (MEP-1777): what changed since the person last looked at this chat.
  const leftOff = useChatWhereYouLeftOff({
    teamId,
    channelId,
    bot,
    userId: user.id,
    visible: visible && !showConnection,
    detail,
    runtimeState: botState,
    questions: [...questions.rows, ...topicQuestions],
    approvals,
    plan: botPlan.ended,
    scrollRef,
  })
  // Mexerica (MEP-2636): what the owner is awaited on; the server shows it to them alone.
  const followed = useFollowConfirmation({
    teamId,
    sessionId: visible && bot && botOwned && detail && !detail.readOnly ? channelId : undefined,
    streaming: preparingFirstReply,
  })
  // Mexerica (MEP-1561): "Keep this way of working?" above the box of the person's own Bot chat.
  const methodProposal = useMethodProposalDock({
    teamId,
    sessionId: channelId,
    enabled: Boolean(visible && bot && botOwned && detail && !detail.readOnly),
    active: preparingFirstReply,
  })
  const agendaOffer = useAgendaSuggestion({
    teamId,
    userId: user.id,
    channelId,
    botId: bot ?? '',
    botName: title,
    messages: stored,
    enabled: Boolean(
      visible &&
      bot &&
      botOwned &&
      detail &&
      !detail.readOnly &&
      !replying &&
      !preparingFirstReply &&
      pending.length === 0 &&
      !methodProposal,
    ),
  })
  // Mexerica (MEP-1770): what else waits for the person comes before suggested replies.
  const [readyDraft, setReadyDraft] = useState<string>()
  const draftKey = composerDraftKey(teamId, channelId)
  const replies = useReplySuggestions(teamId, channelId, messages, {
    empty: Boolean(composer) && readyDraft === draftKey,
    free:
      Boolean(visible && bot && botOwned && detail && !detail.readOnly) &&
      !replying &&
      !methodProposal &&
      !agendaOffer &&
      !pluginPlans.pinned &&
      approvals.length === 0 &&
      topicQuestions.length === 0 &&
      !questions.rows.some(({ key }) => key.startsWith('question-')),
    working: preparingFirstReply,
  })
  const timelineRows = useMemo(
    () =>
      failure.length === 0 && pluginPlans.rows.length === 0 && botPlan.rows.length === 0
        ? extraRows
        : [...extraRows, ...failure, ...pluginPlans.rows, ...botPlan.rows],
    [extraRows, failure, pluginPlans.rows, botPlan.rows],
  )
  const onboardingConnector = bot && botOwned && (
    <OnboardingConnectorActions {...{ teamId, channelId, bot, send }} />
  )

  return (
    <FileDropZone target={dropRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ChannelTitlebar
        teamId={teamId}
        channelId={channelId}
        channel={{ detail, chat, agents: everyAgent }}
        members={side}
        onFind={() => findRef.current?.open()}
        externalDirect={externalDirect}
        title={title}
        bot={bot}
        visible={visible}
        dockOpen={dockOpen}
        grip={grip}
        leading={
          <>
            {titlebarLeading}
            {bridgeBots.length > 0 ? (
              <ExternalBotContext
                channel={channelId}
                bots={bridgeBots}
                lastAsk={lastExternalAsk}
                onOpen={() => setConnectionPage({ channelId, open: true })}
              />
            ) : (
              externalDirect && (
                <span className="text-xs text-tertiary">{t('External Bot unavailable')}</span>
              )
            )}
          </>
        }
        actions={
          <>
            {visible && detail && !detail.readOnly && !detail.archivedAt && !showConnection && (
              <ReturnReminderTrigger
                key={JSON.stringify([user.id, teamId, channelId])}
                scope={{ userId: user.id, teamId, sessionId: channelId }}
              />
            )}
            {games.trigger}
            {motion.trigger}
            <ChatSummaryButton
              teamId={teamId}
              sessionId={channelId}
              kind="channel"
              visible={visible}
            />
            {bot && botOwned && <IncognitoToggle bot={bot} />}
          </>
        }
        className={titlebarClassName}
        scrollRef={scrollRef}
        onOpenTask={canOpenTask ? (onOpenTask ?? onOpenSession) : undefined}
        onOpenNuphosLink={onOpenNuphosLink}
      />
      {!bot && <GroupLeadPause agents={agents} />}
      {bot && botOwned && (
        <BotTopicStrip
          teamId={teamId}
          bot={bot}
          current={channelId}
          mainChatId={channelId}
          onOpen={onOpenSession}
        />
      )}
      {sidechat.dialog}
      {showConnection ? (
        <ExternalBotPage
          teamId={teamId}
          channel={channelId}
          title={title}
          bots={bridgeBots}
          refresh={externalBots.refresh}
          messages={stored}
          onOpenChat={onOpenSession}
          onClose={() => {
            forgetFreshCredential(channelId)
            setConnectionPage({ channelId, open: false })
          }}
        />
      ) : (
        <HeaderEdge className="relative flex min-h-0 flex-1 @container/channel">
          <span ref={sideFrame} aria-hidden className="pointer-events-none absolute inset-0" />
          {visible && bot && detail && (
            <ReplyAnnouncement
              key={channelId}
              name={title}
              reply={latest?.metadata?.sender?.id === bot ? latest.id : undefined}
            />
          )}
          <div
            data-chat-pane=""
            data-private-area=""
            className="flex min-h-0 min-w-0 flex-1 flex-col"
          >
            <div className="relative flex min-h-0 flex-1 flex-col">
              <SessionFindBar ref={findRef} rootRef={scrollRef} active={visible} />
              <div
                ref={scrollRef}
                data-quote-scroll-root=""
                className="min-h-0 flex-1 overflow-y-auto scrollbar-thin pt-8 selectable"
              >
                {/* The column: one box, so its height says when anything below grows, and
            the one width every row takes, the composer's own. */}
                <ChatColumn>
                  {/* A Bot already writing its first message needs no introduction. */}
                  {detail && messages.length === 0 && wearsChannelMark(chat) && (
                    <ChannelStart
                      {...{ teamId, channelId, title, agents }}
                      viewerId={user.id}
                      onAdd={() => {
                        side.setOpen(true)
                        setAdding(true)
                      }}
                    />
                  )}
                  {detail &&
                    messages.length === 0 &&
                    !wearsChannelMark(chat) &&
                    !preparingFirstReply &&
                    !fallbackBot && (
                      <ChannelEmptyState
                        faces={detail.faces}
                        title={title}
                        bot={Boolean(bot)}
                        start={
                          controls.modelSession &&
                          controls.runtime?.value?.provider === 'opencode' && (
                            <ChooseModelStart session={controls.modelSession} />
                          )
                        }
                        banner={questions.banner}
                        onOpenEarlier={
                          earlier && bot ? () => (onOpenTask ?? onOpenSession)(bot) : undefined
                        }
                      />
                    )}
                  {keptMessages?.length ? <KeptTranscript messages={keptMessages} /> : null}
                  {detail && (
                    <QuoteJumpContext.Provider value={jumpToQuoted}>
                      <VisualizePromptContext.Provider value={prompt.actions}>
                        <ChatRewindScope
                          teamId={teamId}
                          channelId={channelId}
                          chat={detail}
                          busy={preparingFirstReply}
                          onChanged={refresh}
                        >
                          <GameChat.Provider value={games.context}>
                            <MotionChat.Provider value={motion.context}>
                              <ChannelMessages
                                messages={withDrafts}
                                events={events}
                                agents={agents}
                                viewerId={user.id}
                                teamId={teamId}
                                onOpenBot={openBot}
                                onOpenNuphosLink={onOpenNuphosLink}
                                channelId={channelId}
                                extraRows={timelineRows}
                                fallbackBot={fallbackBot}
                                external={externalBots}
                                onReply={detail.readOnly ? undefined : handleReply}
                              />
                            </MotionChat.Provider>
                          </GameChat.Provider>
                        </ChatRewindScope>
                      </VisualizePromptContext.Provider>
                    </QuoteJumpContext.Provider>
                  )}
                  {visible && bot && botOwned && detail && !detail.readOnly && (
                    <BrowserLive team={teamId} session={channelId} name={title} />
                  )}
                  {visible && bot && botOwned && detail && !detail.readOnly && (
                    <SpecialistChoice
                      teamId={teamId}
                      userId={user.id}
                      sessionId={channelId}
                      agentId={bot}
                      name={title}
                      revision={
                        !bridgeBots.length && latest?.metadata?.sender?.id === bot
                          ? latest.id
                          : undefined
                      }
                      onOpen={onOpenSession}
                    />
                  )}
                  {pluginPlans.pinned}
                </ChatColumn>
              </div>
              {jump && <JumpToLatestButton {...jump} />}
            </div>
            <WikiQuotePopover
              {...{ teamId, sessionId: channelId, rootRef: scrollRef, externalDirect }}
              active={visible && Boolean(detail && !detail.readOnly)}
              onQuote={handleQuoteSelection}
            />
            <ChatColumn className="@container">
              {/* Inset the composer past the faces on both sides once the column is wide enough. */}
              <div
                ref={setComposer}
                className="relative px-0 @[480px]:px-[2.375rem]"
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && replying && !event.defaultPrevented)
                    setReplying(null)
                }}
              >
                <ChatTurnPauseSlot
                  teamId={teamId}
                  chatId={channelId}
                  group={!bot}
                  visible={visible}
                  revision={`${messages.length}:${String(preparingFirstReply)}`}
                />
                <Composer
                  aboveStatus={
                    <>
                      {leftOff}
                      {botPlan.strip}
                      {visible && chat?.group && detail && !detail.readOnly && !externalDirect && (
                        <GroupQuestionsButton
                          key={JSON.stringify([user.id, teamId, channelId])}
                          teamId={teamId}
                          groupId={channelId}
                          userId={user.id}
                          title={title}
                          agents={agents}
                        />
                      )}
                      {visible &&
                        bot &&
                        botOwned &&
                        detail?.questionsBotId === bot &&
                        prompt.actions && (
                          <TopicResults
                            key={composerScope + bot}
                            scope={{ teamId, userId: user.id, channelId, bot }}
                            messages={stored}
                            onInsert={prompt.actions.insert}
                          />
                        )}
                      {replying ? (
                        <QuoteBanner
                          quote={replying}
                          wholeMessage={!replying.excerpt}
                          onCancel={() => setReplying(null)}
                        />
                      ) : bridgeBots.length > 0 ? (
                        <ExternalBotHint
                          bots={bridgeBots}
                          channel={channelId}
                          lastAsk={lastExternalAsk}
                          fallback={onboardingConnector}
                        />
                      ) : (
                        onboardingConnector
                      )}
                    </>
                  }
                  queued={
                    followed ? (
                      <>
                        {followed}
                        {methodProposal ?? agendaOffer}
                      </>
                    ) : (
                      (methodProposal ?? agendaOffer)
                    )
                  }
                  replies={replies}
                  onSend={send}
                  {...stop}
                  readOnly={detail?.readOnly === true || (externalDirect && !bridgeBots.length)}
                  pendingSeed={prompt.seed}
                  onSeedConsumed={prompt.consumed}
                  draftKey={draftKey}
                  onReplyReady={setReadyDraft}
                  conversationLabel={title}
                  dropRegisterRef={dropRef}
                  mentionScope={{
                    teamId,
                    sessionId: channelId,
                    only: { agents: everyAgent, selfId: user.id },
                    todoist,
                  }}
                  placeholder={t('Message {name}', { name: title })}
                  runtimeControl={controls.runtimeControl}
                  modelSession={controls.modelSession}
                  readOnlyNotice={
                    wearsChannelMark(chat) && !detail?.archivedAt
                      ? {
                          reason: t(
                            'You can read this channel. To reply, ask someone in it to add you.',
                          ),
                        }
                      : undefined
                  }
                  hint={
                    !bot &&
                    !bridgeBots.length &&
                    !externalDirect &&
                    detail && (
                      <WhoAnswers
                        {...{ teamId, channelId, agents, composer }}
                        viewerId={user.id}
                        repliedTo={replying ? repliedAgent(messages, replying.id) : undefined}
                      />
                    )
                  }
                  videoDestination={canKeepVideo ? { channelId } : 'blocked'}
                />
              </div>
            </ChatColumn>
          </div>
          {games.panel}
          {motion.panel}
          {bot && botOwned && (
            <IncognitoSidePanel
              teamId={teamId}
              bot={bot}
              conversationId={channelId}
              foreground={visible && incognitoForeground}
            />
          )}
          {paneBot && (
            <PanelErrorBoundary
              panel="bot-details"
              variant="compact"
              className="w-[300px] shrink-0"
              resetKey={`${teamId}:${channelId}`}
            >
              <BotWhatsappPane
                teamId={teamId}
                bot={paneBot}
                owned={bot ? botOwned : ownsBot(teamId, named?.bot, user.id, agents)}
                runtime={paneBot === bot ? controls.runtime : undefined}
              />
            </PanelErrorBoundary>
          )}
          {bot && (
            <PanelErrorBoundary
              panel="bot-details"
              variant="compact"
              className="w-[300px] shrink-0"
              resetKey={`${teamId}:${channelId}`}
            >
              <BotDetailsPanel
                teamId={teamId}
                bot={bot}
                title={title}
                agents={agents}
                loading={!detail}
                owned={botOwned}
                botState={botState}
                onOpenTask={canOpenTask ? (onOpenTask ?? onOpenSession) : undefined}
                onOpenSession={onOpenSession}
                onOpenLink={onOpenNuphosLink}
                credentials={questions.credentials}
                runtime={controls.runtime}
              />
            </PanelErrorBoundary>
          )}
          {!bot && !externalDirect && detail && (
            <PanelErrorBoundary
              panel="channel-members"
              variant="compact"
              className="w-[300px] shrink-0"
              resetKey={`${teamId}:${channelId}`}
            >
              <ChannelSide
                open={side.open}
                floating={side.narrow}
                onClose={() => side.setOpen(false)}
                adding={adding}
                onAdding={setAdding}
                title={title}
                sessionId={channelId}
                teamId={teamId}
                currentUserId={user.id}
                canManage={detail.isOwner === true || detail.canManage === true}
                onOpenComputers={onOpenAgentSettings}
                channel={{
                  agents: everyAgent,
                  ownerId: detail.owner?.id ?? (detail.isOwner ? user.id : ''),
                  onAgentsChange: refresh,
                  revision: peopleRevision(detail),
                }}
                onMention={
                  detail.readOnly ? undefined : (name, id) => mentionInComposer(composer, name, id)
                }
                onOpenBot={openBot}
                onOpenSession={onOpenSession}
              />
            </PanelErrorBoundary>
          )}
          {!bot && (
            <PanelErrorBoundary
              panel="bot-details"
              variant="compact"
              className="w-[300px] shrink-0"
              resetKey={`${teamId}:${channelId}`}
            >
              <GroupBotDetails
                {...{ teamId, user, agents, refresh, named, onOpenSession, onOpenTask }}
                onOpenLink={onOpenNuphosLink}
              />
            </PanelErrorBoundary>
          )}
        </HeaderEdge>
      )}
    </FileDropZone>
  )
}
