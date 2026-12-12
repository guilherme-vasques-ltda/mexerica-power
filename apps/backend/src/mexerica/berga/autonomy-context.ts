import { isBot } from '@/lib/agent/db/access'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import { connectionPolicyRevisions } from '../connection-policy-store'

import { digest, owner } from './autonomy-store'
import { isBerga } from './marker'
import { readPolicy } from './routing-policy'

import type { Criterion, Rule } from './autonomy-store'
import type { Scope } from './proposal-store'
import type { AgentConversation } from '@/lib/agent/db/shared'

const projection = {
  userId: 1,
  teamId: 1,
  sessionId: 1,
  title: 1,
  avatar: 1,
  kind: 1,
  public: 1,
  instructions: 1,
  'metadata.source': 1,
  botOnboarding: 1,
  generalAccess: 1,
  participantIds: 1,
  runtimeId: 1,
  agentRuntime: 1,
  settingsRevision: 1,
  credentialAccess: 1,
  mexericaGmailGrant: 1,
}

function fingerprint(row: AgentConversation) {
  return [
    row._id,
    row.sessionId,
    row.title,
    row.instructions,
    row.public,
    row.runtimeId,
    row.agentRuntime,
    row.settingsRevision,
    row.credentialAccess,
    row.mexericaGmailGrant,
  ]
}

function available(row?: AgentConversation) {
  return (
    row &&
    isBot(row) &&
    !isBerga(row) &&
    row.botOnboarding !== 'active' &&
    row.botOnboarding !== 'pending'
  )
}

function validReader(row: AgentConversation, tool?: string) {
  const leader = isBerga(row) && row.generalAccess === 'none' && !row.participantIds?.length

  if (tool === 'berga_overview') return leader
  if (tool === 'berga_directory') return available(row)

  return tool === 'list_agent_runtimes' && (leader || available(row))
}

async function currentChannel(input: Pick<Rule, 'originChannelId' | 'originSessionId' | 'userId'>) {
  if (!input.originChannelId) return true
  const { ownerBotChat } = await import('@/lib/agent/decision-channel-reply')

  return (await ownerBotChat(input.originSessionId, input.userId)) === input.originChannelId
}

// A private channel can also wake for a report or answer. Bind a repeated wake
// to the same fresh, native post. The post never grants authority by itself.
export async function privatePost(scope: Scope, channelId: string) {
  const post = await agentMessages().findOne(
    { userId: scope.userId, sessionId: channelId },
    {
      sort: { index: -1 },
      projection: { messageId: 1, role: 1, metadata: 1, createdAt: 1, turnKind: 1 },
    },
  )
  const meta = post?.metadata

  if (
    post?.role !== 'user' ||
    post.turnKind ||
    meta?.source !== 'nuphos' ||
    meta.sender.type !== 'user' ||
    meta.sender.id !== scope.userId ||
    meta.sender.onBehalfOf ||
    meta.requestId ||
    meta.unattested ||
    meta.cliTokenId ||
    meta.sourceSessionId ||
    post.createdAt.getTime() <= Date.now() - 10 * 60_000
  )
    return

  return post.messageId
}

export async function autonomyContext(input: Criterion | Rule) {
  const ids = [input.originSessionId]

  if (input.kind === 'handoff' && input.botId) ids.push(input.botId)
  const rows = await agentConversations()
    .find(
      {
        ...owner(input),
        sessionId: { $in: ids },
        archivedAt: { $exists: false },
        parentSessionId: { $exists: false },
        external: { $exists: false },
        kind: { $ne: 'channel' },
      },
      { projection },
    )
    .toArray()
  const origin = rows.find((row) => row.sessionId === input.originSessionId)

  if (!origin) return
  const originKey = [fingerprint(origin), await connectionPolicyRevisions(input.teamId, ids)]

  if (input.kind === 'read') {
    if (!validReader(origin, input.tool)) return

    return { origin: origin.title, fingerprint: digest([originKey]) }
  }
  const target = rows.find((row) => row.sessionId === input.botId)

  if (
    !target ||
    target === origin ||
    !available(origin) ||
    !available(target) ||
    !(await currentChannel(input))
  )
    return
  const policy = await readPolicy(input, target.sessionId)

  return {
    origin: origin.title,
    target: target.title,
    fingerprint: digest([originKey, fingerprint(target), policy]),
  }
}
