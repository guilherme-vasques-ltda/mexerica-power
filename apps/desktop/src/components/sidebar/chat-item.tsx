// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { waitingInputRequests } from '../../lib/agentInputRequests'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import {
  chatRowIndicator,
  isToolApproval,
  runtimeTurnActive,
  runtimeBackgroundRunning,
} from '../../lib/runtimeExecution'
import { sidebarTaskState } from '../../lib/sidebarTaskState'
import { rowDot } from '../../lib/subAgentState'
import { WokeBadge } from '../../mexerica/conversation-lifecycle/WokeBadge'
import { conversationProjectId } from '../../mexerica/projects/sidebar'
import { runFailed } from '../../mexerica/home/runFailed'
import { botOfChannel } from '../channels/botChannel'
import { ChatIcon } from '../channels/channelParts'
import { canChangeGroupPhoto } from '../channels/canChangeGroupPhoto'

import { chatPreview, chatTime } from './chat-preview'
import { chatRowAccess } from './chat-row-access'
import { chatRowIcon } from './chat-row-icon'
import { ChatRowStatus } from './ChatRowStatus'
import { PhoneViewingBadge } from './PhoneViewingBadge'
import { SessionResources } from './SessionResources'

import type { Item } from './types'
import type { AgentConversation } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

/** Whether the row belongs on the Bots page (chats and Bots) rather than Tasks. */
export function onBotsPage(conversation: Pick<AgentConversation, 'avatar' | 'kind'>): boolean {
  return conversation.kind === 'channel' || isBotRow(conversation)
}

/** One chat row in the sidebar; the caller adds its row actions. */
export function chatSidebarItem({
  conversation,
  teamId,
  active,
  hasDraft = false,
  runtimeState,
  unread,
  picked,
  lifecycleEnabled = false,
}: {
  conversation: AgentConversation
  teamId: string
  active: boolean
  hasDraft?: boolean
  runtimeState: RuntimeExecution | undefined
  unread: boolean
  /** A face picked in this app since the list loaded (null: taken away), which wins. */
  picked?: string | null
  /** The server announced lifecycle and the local switch is on. */
  lifecycleEnabled?: boolean
}): Item {
  const isBot = isBotRow(conversation, picked)
  const questions = waitingInputRequests(conversation)
  const approvals = runtimeState?.requests?.filter(isToolApproval) ?? []
  const waiting =
    questions.length > 0 || Boolean(conversation.signInRequest) || approvals.length > 0
  const inputRequestedAt = Math.max(
    Date.parse(conversation.signInRequest?.askedAt ?? '') || 0,
    ...questions.map((question) => Date.parse(question.askedAt) || 0),
    ...approvals.map((approval) => approval.createdAt || 0),
  )
  const dot = waiting ? 'waiting' : unread ? 'unread' : rowDot(conversation, runtimeState, unread)
  const status = <ChatRowStatus runtimeState={runtimeState} />
  const foldedIndicator = chatRowIndicator(runtimeState, false)

  return {
    key: `agent-session:${conversation.sessionId}`,
    label:
      conversation.title ||
      conversation.firstMessage ||
      // An unnamed chat is called by its other members; until anyone joins, this.
      (conversation.kind === 'channel' ? t('New Group Chat') : t('Untitled task')),
    ...chatRowIcon(conversation),
    preview: chatPreview(conversation.lastMessage, conversation.faces),
    ...(conversation.lastMessage?.mine && { previewMine: true }),
    lastActiveAt: conversation.lastActiveAt,
    unread,
    time: chatTime(conversation.lastActiveAt),
    description: (
      <SessionResources
        sessionId={conversation.sessionId}
        teamId={teamId}
        resources={conversation.linkedResources ?? []}
      />
    ),
    provider: conversation.agentRuntime,
    enabled: true,
    active,
    ...(hasDraft && !waiting && { hasDraft: true }),
    ...(conversation.kind === 'channel'
      ? {
          channel: true,
          botChannelOf: botOfChannel(conversation),
          ...(canChangeGroupPhoto(conversation) && {
            groupPhotoChat: { faces: conversation.faces, groupPhoto: conversation.groupPhoto },
          }),
        }
      : {}),
    ...(isBot
      ? {
          bot: true,
          face: (
            <ChatIcon
              faces={[
                {
                  id: conversation.sessionId,
                  name: conversation.title,
                  agent: {
                    avatar: conversation.avatar,
                    avatarBackground: conversation.avatarBackground,
                    provider: conversation.agentRuntime,
                  },
                },
              ]}
              title={conversation.title}
              sidebar
            />
          ),
        }
      : {}),
    ...chatRowAccess(conversation),
    ...(!conversation.external && conversation.watching !== undefined
      ? { watching: conversation.watching }
      : {}),
    // A Bot stands on its own: even one an agent nested is a top-level Bot, never a sub-task.
    ...(conversation.parentSessionId && !isBot
      ? { parentKey: `agent-session:${conversation.parentSessionId}` }
      : {}),
    href: pageLocationForNavigation(
      emptyNavigation({ kind: 'team', teamId }, 'team.agent', {
        agentSessionId: conversation.sessionId,
      }),
    ).href,
    trailing: status,
    ...(conversation.lifecycle && { lifecycle: conversation.lifecycle }),
    // A phone viewing this chat's dock tab shows here too, where the tab itself may be out of
    // sight. Not in the trailing slot: hover swaps that for the row's actions, hiding Stop.
    note:
      lifecycleEnabled && conversation.lifecycle?.wokeReason ? (
        <>
          <PhoneViewingBadge sessionId={conversation.sessionId} />
          <WokeBadge reason={conversation.lifecycle.wokeReason} />
        </>
      ) : (
        <PhoneViewingBadge sessionId={conversation.sessionId} />
      ),
    foldedStatus: foldedIndicator === 'none' ? undefined : status,
    foldedIndicator,
    dot,
    ...(inputRequestedAt && { inputRequestedAt }),
    failed: runFailed(runtimeState),
    taskState:
      isBot || conversation.kind === 'channel'
        ? undefined
        : sidebarTaskState({
            waiting,
            working:
              runtimeTurnActive(runtimeState ?? conversation.runtimeState) ||
              runtimeBackgroundRunning(runtimeState ?? conversation.runtimeState) ||
              Boolean(conversation.activeRun),
            unread,
          }),
    ...(conversation.workspace && { projectPath: conversation.workspace.path }),
    mexericaProjectId: conversationProjectId(conversation),
  }
}
