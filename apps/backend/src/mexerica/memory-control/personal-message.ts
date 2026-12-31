// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { PERSONAL_MEMORY_TEXT_LIMIT } from '@/lib/agent/memory-slots/types-records'
import { getTeamMembership } from '@/lib/identity/teams'
import { findSecrets } from '@/lib/secrets/scan'
import { externalLinks, privateAppTask } from '@/mexerica/internal-audience'
import { projectBotAbove } from '@/mexerica/projects/bot-marker'

import { attestedOwner } from './evidence'
import { allows, digest, preferences } from './settings'

import type { Owner, Preferences } from './settings'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { ClientSession } from 'mongodb'

type Task = Owner & { sessionId: string }
type Message = Task & { messageId: string }
export type OwnerConfirmation = { messageId: string; fingerprint: string }

export async function personalMessageTask(
  owner: Task,
  session?: ClientSession,
  locked?: Preferences,
  includeBerga = false,
) {
  const { userId, teamId, sessionId } = owner

  if (
    config.agent.memoryProvider !== 'native' ||
    !allows(locked ?? (await preferences(owner, session)), sessionId) ||
    !(await getTeamMembership(userId, teamId))
  )
    return false
  const task = await agentConversations().findOne({ sessionId, userId, teamId }, { session })

  return Boolean(
    task &&
    !task.mexericaProjectId &&
    !projectBotAbove(task) &&
    !task.reservedFromBots &&
    !task.reservedMemberId &&
    !task.agentSessionIds?.length &&
    (!task.memoryProvider || task.memoryProvider === 'native') &&
    privateAppTask(task, owner, await externalLinks([sessionId]), includeBerga),
  )
}

export async function personalMemoryText(text: string) {
  const normalized = text.normalize('NFKC')

  return (
    !/\[REDACTED(?::[^\]]+)?\]/iu.test(normalized) &&
    (await findSecrets(text)).length === 0 &&
    (text === normalized || (await findSecrets(normalized)).length === 0)
  )
}

export function ownerText(row: AgentMessage, userId: string) {
  if (
    row.role !== 'user' ||
    row.origin ||
    row.turnKind ||
    row.turnOrigin ||
    row.moderationRemovedAt ||
    row.textRemovedAt ||
    !attestedOwner(row, userId) ||
    row.metadata?.sender.removed ||
    row.metadata?.botTopicRelay ||
    row.metadata?.channelPost ||
    row.parts.length !== 1
  )
    return
  const part = row.parts[0] as { type?: unknown; text?: unknown } | null
  const text = part?.type === 'text' && typeof part.text === 'string' ? part.text.trim() : ''

  // Exclude composer paste chips, Markdown quotes, code fences and slash commands.
  if (
    text &&
    text.length <= PERSONAL_MEMORY_TEXT_LIMIT &&
    !/^[\t ]*(?:>|\x60{3}|~{3})/mu.test(text) &&
    !text.startsWith('/')
  )
    return text
}

export async function personalMessageDraft(
  owner: Message,
  session?: ClientSession,
  locked?: Preferences,
  includeBerga = false,
) {
  if (!(await personalMessageTask(owner, session, locked, includeBerga))) return
  const { userId, sessionId, messageId } = owner
  const row = await agentMessages().findOne({ userId, sessionId, messageId }, { session })
  const text = row && ownerText(row, userId)

  if (!text || !row?._id || !(await personalMemoryText(text))) return

  return { text, fingerprint: digest(owner.teamId, sessionId, messageId, row._id, text) }
}
