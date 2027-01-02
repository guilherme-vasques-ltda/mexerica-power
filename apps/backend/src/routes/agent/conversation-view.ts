// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { normalizeConversationActivitySource } from '@/lib/agent/conversation-activity-source'
import { normalizeConversationTriggerRun } from '@/lib/agent/conversation-trigger-run'
import { canReply, generalAccessOf } from '@/lib/agent/db/access'
import { conversationReadState } from '@/lib/agent/db/read-state'
import { isShareable } from '@/lib/agent/db/shareable'
import { fetchDirectoryUsers } from '@/lib/agent/directory'
import { slackThreadFallbackUrl } from '@/lib/agent/session-thread-resources'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { getTeamMembers } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { slackApiGet } from '@/lib/slack/api'
import { isBerga } from '@/mexerica/berga/marker'
import { instructionsShownTo } from '@/mexerica/chat-settings/instructions-privacy'
import { lifecycleOf } from '@/mexerica/conversation-lifecycle/lifecycle'
import { privateAppTask } from '@/mexerica/internal-audience'
import { rewindFields } from '@/mexerica/rewind/view'
import { shownStatus } from '@/mexerica/decision-cards/shown-cut'

import { serializeConversationDoc } from './transcript'

import type { AgentConversation } from '@/lib/agent/db'
import type { ConversationAccess } from '@/lib/agent/db/access'
import type { NuphosUser } from '@/lib/identity'
import type { SlackAgentThread } from '@/lib/slack/agent-bot'

export type ConversationOwner = Pick<NuphosUser, 'id' | 'name' | 'email' | 'avatarURL'> & {
  // Former member (removed from the team, or account deleted). Clients render
  // these dimmed with a "Deactivated" tag.
  deactivated?: boolean
  /** Mexerica: the account was deleted and anonymized; clients show a neutral label (MEP-1272). */
  removed?: true
}

export function serializeConversationActiveRun(
  run: { streamId: string; startedAt: string | null } | null | undefined,
) {
  if (!run) return null
  const startedAtMs = run.startedAt ? Number(run.startedAt) : Number.NaN

  return {
    streamId: run.streamId,
    startedAt: Number.isFinite(startedAtMs) ? new Date(startedAtMs).toISOString() : run.startedAt,
  }
}

type SlackThreadLink = {
  workspaceId: string
  channelId: string
  threadTs: string
  url: string | null
}

async function getSlackPermalink(channelId: string, threadTs: string): Promise<string | null> {
  const token = config.slack.botToken

  if (!token) return null

  try {
    const json = await slackApiGet(token, 'chat.getPermalink', {
      channel: channelId,
      message_ts: threadTs,
    })

    return json.permalink ?? null
  } catch (err) {
    logError(
      'slack.agent.permalink.failed',
      err,
      { slack_channel_id: channelId, slack_thread_ts: threadTs },
      'warn',
    )

    return null
  }
}

export async function buildSlackThreadLink(
  thread: SlackAgentThread | null,
): Promise<SlackThreadLink | null> {
  if (!thread) return null
  const permalink = await getSlackPermalink(thread.slackChannelId, thread.slackThreadTs)

  return {
    workspaceId: thread.slackWorkspaceId,
    channelId: thread.slackChannelId,
    threadTs: thread.slackThreadTs,
    url:
      permalink ??
      slackThreadFallbackUrl(thread.slackWorkspaceId, thread.slackChannelId, thread.slackThreadTs),
  }
}

export async function buildConversationOwnerMap(
  teamId: string | undefined,
  userIds: readonly string[],
): Promise<Map<string, ConversationOwner>> {
  const ownerById = new Map<string, ConversationOwner>()

  if (teamId) {
    // Removed members still own their old conversations — attribute those by
    // name (tagged as deactivated) instead of "Unknown user".
    const members = await getTeamMembers(teamId, { includeRemoved: true })

    for (const member of members) {
      // A re-added user has both a tombstoned and an active entry; the active
      // one must win regardless of array order.
      if (member.removedAt && ownerById.has(member.id)) continue
      ownerById.set(member.id, {
        id: member.id,
        name: member.removedAt ? member.username || member.name : member.name,
        email: member.email,
        avatarURL: member.avatarURL,
        ...(member.removedAt ? { deactivated: true } : {}),
      })
    }
  }

  const missingUserIds = Array.from(new Set(userIds.filter((id) => id && !ownerById.has(id))))

  if (missingUserIds.length > 0) {
    const cachedUsers = await fetchDirectoryUsers(missingUserIds)

    for (const userId of missingUserIds) {
      const cachedUser = cachedUsers[userId]

      if (!cachedUser) continue
      // In team scope anyone resolved via the directory is no longer a
      // team member (e.g. their account was deleted outright), so tag them too.
      const cachedName = cachedUser.username || cachedUser.name

      ownerById.set(userId, {
        id: userId,
        name:
          teamId && cachedName
            ? cachedName
            : cachedUser.name || cachedUser.username || 'Unknown user',
        email: '',
        avatarURL: cachedUser.avatarURL,
        ...(teamId ? { deactivated: true } : {}),
        ...(cachedUser.removed ? { removed: true as const } : {}),
      })
    }
  }

  return ownerById
}

export function serializeConversationForViewer(
  conversation: Record<string, unknown> & { userId: string },
  viewer: NuphosUser,
  ownerById: Map<string, ConversationOwner>,
  slackThread: Pick<SlackAgentThread, 'origin'> | null | undefined,
  /** From resolveConversationAccess: a participant replies while they may use its computer. */
  access: ConversationAccess | null,
  answering?: ReadonlySet<string>,
) {
  const isOwner = conversation.userId === viewer.id
  const grants = conversation as unknown as AgentConversation
  const berga = isBerga(grants)
  const owner =
    ownerById.get(conversation.userId) ??
    (isOwner
      ? {
          id: viewer.id,
          name: viewer.name,
          email: viewer.email,
          avatarURL: viewer.avatarURL,
        }
      : {
          id: conversation.userId,
          name: 'Unknown user',
          email: '',
          avatarURL: '',
        })

  const metadata =
    conversation.metadata && typeof conversation.metadata === 'object'
      ? (conversation.metadata as Record<string, unknown>)
      : undefined
  const triggerRun = normalizeConversationTriggerRun(metadata)

  return {
    ...serializeConversationDoc(conversation, answering, viewer.id),
    approvalCards: grants.approvalCards?.map((card) => ({
      waitId: card.waitId,
      toolCallId: card.toolCallId,
      toolName: card.toolName,
      askedAt: card.askedAt,
      status: shownStatus(card),
      canAnswer: card.actorUserId === viewer.id && canReply(access),
      chatClosable: card.chatClosable,
      ...(card.status === 'waiting' && { canQueueMessage: true }),
      delivery: card.delivery,
      // Mexerica (MEP-1830): the app offers "I don't understand" only where the server says so.
      ...(card.status === 'waiting' && { explainable: true }),
      ...(card.actorUserId === viewer.id && {
        // This server takes `again` and `dismiss`.
        askAgain: true,
        ...(card.action && { action: card.action }),
      }),
      ...(shownStatus(card) === 'answered' && { late: true }),
    })),
    instructions: instructionsShownTo(conversation, viewer.id),
    claudeCodeRuntimeAttached: true,
    agentRuntime: runtimeProvider(conversation.agentRuntime),
    runtimeId: conversation.runtimeId,
    ...(config.mexericaEngineEnabled &&
    isOwner &&
    grants.agentRuntime === 'mexerica-engine' &&
    grants.mexericaPreviousEngine
      ? { engineReturnRuntimeId: grants.mexericaPreviousEngine.runtimeId }
      : {}),
    runtimeLabel: conversation.runtimeLabel,
    activitySource: normalizeConversationActivitySource(
      typeof metadata?.source === 'string' ? metadata.source : undefined,
      slackThread,
    ),
    ...(triggerRun ? { triggerRun } : {}),
    ...rewindFields(grants, isOwner, Boolean(slackThread)),
    ...(config.projectNotes &&
    config.projectsArea &&
    config.projectDecisionWrites &&
    !slackThread &&
    grants.teamId &&
    privateAppTask(
      grants,
      {
        sessionId: grants.sessionId,
        teamId: grants.teamId,
        userId: viewer.id,
      },
      new Set(),
    )
      ? { canStartSelectedProject: true }
      : {}),
    owner,
    isOwner,
    watching: grants.watcherIds?.includes(viewer.id) ?? false,
    // Someone else's Task is archived for them when they archived it for themselves.
    archivedAt: grants.archivedAt ?? grants.memberArchivedAt?.[viewer.id],
    // Per-viewer "Concluded for now" / snooze state (MEP-1385); always present on new servers.
    lifecycle: lifecycleOf(grants, viewer.id),
    // Who archived and restored it names people and agents: the owner's alone.
    archiveLog: isOwner ? grants.archiveLog : undefined,
    // What this viewer may do; the list and detail routes only return what
    // they may at least read, so null here means a personal conversation.
    access,
    generalAccess: generalAccessOf(grants),
    // Whether Share is offered: never on a Bot, its chat, or what an agent opened.
    ...(berga ? { berga: true } : {}),
    shareable: !berga && isShareable(grants),
    readOnly: !canReply(access),
    // iOS v0.8.0 and earlier read these two and treat a missing value as
    // false, which hides steering, approvals and Stop during a turn. Anyone
    // who can reply may steer or stop, so both follow reply access.
    canCancelRun: canReply(access),
    canRespondToRun: canReply(access),
    // Moving the runtime, credentials, Full Access and archiving are the owner's.
    // Kept for clients that read it.
    canManage: isOwner,
    // Someone else in a Task archives it for themselves alone; a group chat they leave.
    canArchive:
      !berga &&
      (isOwner ||
        (conversation.kind !== 'channel' && (grants.participantIds?.includes(viewer.id) ?? false))),
    // A channel's members each have their own marker; any other conversation is the owner's.
    ...(isOwner || conversation.kind === 'channel'
      ? conversationReadState(conversation, viewer.id)
      : { activitySeq: undefined, readSeq: undefined, unread: false }),
  }
}
