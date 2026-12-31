// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef } from 'react'

import { usePaneId, useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { t } from '../../i18n'
import {
  dismissBotDetails,
  releaseBotDetails,
  setBotDetailsNarrow,
  setBotDetailsOpen,
  useBotDetailsOpen,
} from '../../lib/botDetailsPanel'
import { useChatSummaryDocked } from '../../lib/chatSummaryPanel'
import { wearsChannelMark } from '../../mexerica/channels/channel'
import { BotSettingsSections } from '../../mexerica/bot-settings/BotSettingsSections'
import { BotGoals } from '../../mexerica/goals/BotGoals'
import { selectInboxQuestion } from '../../views/inbox/inboxSelection'
import { EditableConversationTitle } from '../agent/panel/ConversationTitleEditor'
import { useBypassControl } from '../agent/panel/sessionBypass'
import { sessionDesktopsOf } from '../agent/panel/shells'
import { ChatSummaryPanel } from '../agent/summary/ChatSummaryPanel'
import { useChatSummaryShortcut } from '../agent/summary/useChatSummaryShortcut'
import { useSessionInputRequests } from '../agent/summary/useSessionInputRequests'
import { useAgentSessions } from '../sidebar/agentSessions'
import { setSidebarMode } from '../sidebar/sidebarModeStore'
import { Kbd } from '../ui/kbd'
import { Tooltip } from '../ui/tooltip'

import { BotAccessSection } from './BotAccessSection'
import { botOfChannel } from './botChats'
import { BotDetailsCard } from './BotDetailsCard'
import { ChatHeaderIcon } from './channelParts'
import { canChangeGroupPhoto } from './canChangeGroupPhoto'
import { GroupPhotoButton } from './GroupPhotoButton'
import { useNoRoomBeside } from './useNoRoomBeside'

import type { AgentConversation, ChannelAgent, ChannelFace } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { CredentialSelectorControl } from '../agent/panel/credentialSections'
import type { RuntimeControl } from '../agent/panel/RuntimeSelector'
import type { ReactNode } from 'react'

/** A Bot chat's face and name: one button for the Bot's details beside the chat, as ⌘I is. */
function BotDetailsToggle({
  bot,
  faces,
  title,
  visible,
}: {
  bot: string
  faces?: ChannelFace[]
  title: string
  visible: boolean
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const open = useBotDetailsOpen(bot)
  const paneActive = useWorkspacePane()?.active !== false

  // A Task opened over the chat leaves it inert and takes ⌘I for its own panel.
  useChatSummaryShortcut(visible && paneActive, () => {
    if (ref.current?.closest('[inert]')) return false
    setBotDetailsOpen(bot, !open)

    return true
  })

  // The heading clips what overflows it, so the button stays inside it; a chevron says it opens
  // something, and points back once it has.
  return (
    <Tooltip
      side="bottom"
      content={
        <span className="flex items-center gap-2">
          {t('Bot details')}
          <Kbd combo="mod+i" />
        </span>
      }
    >
      <button
        ref={ref}
        type="button"
        data-summary-toggle
        aria-expanded={open}
        aria-label={t('Bot details')}
        onClick={() => setBotDetailsOpen(bot, !open)}
        className="group titlebar-no-drag flex h-9 min-w-0 shrink items-center gap-2 rounded-lg ps-1 pe-1.5 text-start text-[15px] font-semibold text-main outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus aria-expanded:bg-state-selected"
      >
        <ChatHeaderIcon faces={faces} title={title} loading={false} />
        <span dir="auto" className="min-w-0 truncate">
          {title}
        </span>
        <ChevronRight
          aria-hidden
          className="size-3.5 shrink-0 text-tertiary transition-transform group-hover:text-secondary group-aria-expanded:rotate-180 group-aria-expanded:text-secondary rtl:-scale-x-100 motion-reduce:transition-none"
        />
      </button>
    </Tooltip>
  )
}

/** A chat's face and name in its header; a Bot's open the Bot's details, a group chat's owner renames it. */
export function ChannelHeading({
  teamId,
  chat,
  title,
  visible,
  detail,
}: {
  teamId: string
  /** A quiet line under a channel's name. */
  detail?: ReactNode
  /** Undefined while the chat loads. */
  chat:
    | {
        sessionId: string
        isOwner?: boolean
        faces?: ChannelFace[]
        group?: true
        groupPhoto?: string
        external?: AgentConversation['external']
        externalBotDirect?: true
      }
    | undefined
  title: string
  visible: boolean
}) {
  const bot = botOfChannel(chat)
  const mark = wearsChannelMark(chat)

  if (bot) return <BotDetailsToggle bot={bot} faces={chat?.faces} title={title} visible={visible} />

  return (
    <>
      {chat && canChangeGroupPhoto(chat) ? (
        <GroupPhotoButton
          key={chat.sessionId}
          teamId={teamId}
          chat={chat}
          title={title}
          mark={mark}
        />
      ) : (
        <ChatHeaderIcon
          faces={chat?.faces}
          groupPhoto={chat?.groupPhoto}
          title={title}
          loading={!chat}
          mark={mark}
        />
      )}
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 text-[15px] font-semibold leading-5 text-main [&_button]:text-start [&_button_svg]:opacity-100">
          <EditableConversationTitle
            sessionId={chat?.sessionId ?? null}
            teamId={teamId}
            title={title}
            canRename={chat?.isOwner === true}
          />
        </span>
        {detail}
      </span>
    </>
  )
}

/** The Task summary panel of the Bot's own session, led by a card of the Bot. `loading`: the chat has not loaded yet. */
export function BotDetailsPanel({
  teamId,
  bot,
  title,
  agents,
  loading,
  owned,
  botState,
  onOpenTask,
  onOpenSession,
  onOpenLink,
  credentials,
  runtime,
  asked,
  readable = true,
}: {
  teamId: string
  bot: string
  /** Changes each time a post names this Bot: the details open once the width is measured. */
  asked?: object
  /** False where the server hides the Bot's own settings from the viewer: a group chat's other members. */
  readable?: boolean
  title: string
  agents: ChannelAgent[]
  loading: boolean
  owned: boolean
  botState: RuntimeExecution | undefined
  onOpenTask?: (sessionId: string) => void
  onOpenSession: (sessionId: string) => void
  onOpenLink?: (href: string) => void
  /** The Bot's selection, for its Access section; undefined until it loads. */
  credentials: CredentialSelectorControl | undefined
  /** The owner's control of the Bot's runtime, for its Runtime section. */
  runtime: RuntimeControl | undefined
}) {
  const frameRef = useRef<HTMLSpanElement>(null)
  const narrow = useNoRoomBeside(frameRef, useChatSummaryDocked(usePaneId()))
  const bypassControl = useBypassControl(readable ? bot : undefined)
  const inputQueue = useSessionInputRequests(bot, teamId)
  // The sidebar's row of the Bot stands in until the chat loads.
  const listed = useAgentSessions(teamId).data?.find((row) => row.sessionId === bot)
  const agent = agents.find((face) => face.sessionId === bot) ?? {
    avatar: listed?.avatar,
    avatarBackground: listed?.avatarBackground,
    provider: listed?.agentRuntime,
  }

  const open = useBotDetailsOpen(bot)

  const handled = useRef<object | undefined>(undefined)
  const settling = useRef(false)

  useLayoutEffect(() => {
    if (narrow === undefined) return
    setBotDetailsNarrow(bot, narrow)
    // The first width may be stale; the measure that follows it in the same frame corrects it.
    if (asked && (handled.current !== asked || settling.current)) {
      handled.current = asked
      settling.current = true
      setBotDetailsOpen(bot, true)
      requestAnimationFrame(() => {
        settling.current = false
      })
    }
  }, [bot, narrow, asked])
  useEffect(() => () => releaseBotDetails(bot), [bot])

  return (
    <>
      {/* Fills the area under the header, open or closed, to tell whether the details fit beside. */}
      <span ref={frameRef} aria-hidden className="pointer-events-none absolute inset-0" />
      <ChatSummaryPanel
        // Closed until measured, so a narrow window does not show them beside first.
        open={narrow !== undefined && open}
        popover={narrow === true}
        label={t('Bot details')}
        onClose={() => setBotDetailsOpen(bot, false)}
        onDismiss={() => dismissBotDetails(bot)}
        sessionId={bot}
        teamId={teamId}
        onOpenLink={(url) => onOpenLink?.(url)}
        onOpenSession={onOpenSession}
        onOpenRequest={(sessionId) => onOpenSession(sessionId)}
        // A Bot's questions, its own and its Tasks', are answered in the Inbox, open on the one picked.
        onSelectRequest={(request) => {
          // As the Inbox tab and then the question would: the sidebar shows the Inbox list too.
          setSidebarMode(teamId, 2)
          selectInboxQuestion(teamId, request.inputRequest.id)
          onOpenLink?.(`/teams/${teamId}/inbox`)
        }}
        requests={inputQueue.requests}
        requestsLoaded={inputQueue.loaded}
        requestsFailed={inputQueue.failed}
        access={
          <BotAccessSection
            credentials={credentials}
            bypassControl={bypassControl}
            owned={owned}
            teamId={teamId}
            botId={bot}
            compact
          />
        }
        lead={
          <>
            <BotDetailsCard
              teamId={teamId}
              bot={bot}
              title={title}
              agent={agent}
              loading={loading && !listed}
              owned={owned}
              onOpenTask={onOpenTask && (() => onOpenTask(bot))}
              canOpenDesktop={
                sessionDesktopsOf(teamId, { runtimeState: botState, foreign: !owned }).canOpen ===
                true
              }
              onClose={() => setBotDetailsOpen(bot, false)}
            />
            {owned && readable && open && (
              <BotGoals teamId={teamId} bot={bot} title={title} onOpen={onOpenSession} />
            )}
            <BotSettingsSections
              key={bot}
              teamId={teamId}
              bot={bot}
              runtime={runtime}
              listed={listed}
              owned={owned}
              readable={readable}
            />
          </>
        }
      />
    </>
  )
}
