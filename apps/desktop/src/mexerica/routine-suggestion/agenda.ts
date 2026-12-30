import { textOf } from '../../components/channels/channelReply.ts'
import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata.ts'
import { nextOccurrencesAfter } from '../../views/triggers/calendar/occurrences.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'
import type { AgentTrigger, CreateAgentTriggerInput } from '../../api/agent-trigger-types'

const week = 7 * 24 * 60 * 60 * 1_000

const normalized = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/[.!?]$/u, '')
    .replace(/\s+/gu, ' ')
    .trim()

const englishAgenda =
  /^(?:please )?(?:show|list|summarize)(?: me)? (?:my |the )?(?:next|upcoming) automations$/u
const portugueseAgenda =
  /^(?:me )?(?:mostre|liste|resuma)(?: (?:as|minhas|as minhas))? (?:proximas automacoes|agenda (?:das|de) automacoes)$/u

/** Two answered requests for the same supported read, in one person's chat with their own Bot. */
export function agendaSuggestion(
  messages: readonly AgentPersistedMessage[],
  userId: string,
  botId: string,
  example: string,
  now: Date,
  distinctDaysIn?: string,
): string | null {
  let ownReply = false
  let latest: { id: string; text: string; at: number } | undefined
  const calendar = distinctDaysIn
    ? new Intl.DateTimeFormat('en-CA', { timeZone: distinctDaysIn })
    : undefined
  const canonical = normalized(example)

  for (const post of messages.slice(-24).reverse()) {
    const meta = parseMessageMetadata(post.metadata)

    if (!meta) return null
    if (meta.sender.type !== 'user') {
      ownReply ||=
        meta.source === 'agent.thread' &&
        meta.sourceSessionId === botId &&
        meta.sender.id === botId &&
        !meta.initiative &&
        !meta.guest &&
        !post.turnOrigin
      continue
    }
    if (
      meta.source !== 'nuphos' ||
      meta.sender.id !== userId ||
      meta.sender.onBehalfOf ||
      meta.requestId ||
      post.parts.some((part) => (part as { type?: string })?.type !== 'text')
    )
      return null
    if (!ownReply) return null
    const at = Date.parse(meta.sentAt)
    const text = normalized(textOf(post))

    if (
      !Number.isFinite(at) ||
      Math.abs(now.getTime() - at) > week ||
      (!englishAgenda.test(text) && !portugueseAgenda.test(text) && text !== canonical)
    )
      return null
    if (latest) {
      if (latest.text !== text || at > latest.at) return null
      if (!calendar || calendar.format(latest.at) !== calendar.format(at)) return latest.id
    } else latest = { id: post.id, text, at }
    ownReply = false
  }

  return null
}

/** The same authorized calendar entries as the Desktop calendar, with no Bot or external calls. */
export function upcomingAgenda(
  rows: readonly AgentTrigger[],
  userId: string,
  teamId: string,
  now: Date,
) {
  const end = now.getTime() + week
  const occurrences = rows.flatMap((row) => {
    if (
      row.userId !== userId ||
      row.teamId !== teamId ||
      !row.enabled ||
      row.triggerType !== 'cron' ||
      !row.cronExpression
    )
      return []
    const [start] = nextOccurrencesAfter(row.cronExpression, now, 1, row.timeZone || 'UTC')

    return start &&
      start.getTime() < end &&
      (!row.expiresAt || start.getTime() < Date.parse(row.expiresAt))
      ? [{ id: row.id, name: row.name, start }]
      : []
  })

  return occurrences.sort((a, b) => a.start.getTime() - b.start.getTime())
}

export function equivalentRoutine(
  rows: readonly AgentTrigger[],
  input: Omit<CreateAgentTriggerInput, 'dedupeKey'>,
  userId: string,
  teamId: string,
): AgentTrigger | undefined {
  return rows.find(
    (row) =>
      row.userId === userId &&
      row.teamId === teamId &&
      row.triggerType === 'cron' &&
      row.targetSessionId === input.targetSessionId &&
      row.cronExpression === input.cronExpression &&
      row.timeZone === input.timeZone &&
      row.messageTemplate.trim() === input.messageTemplate.trim() &&
      !row.expiresAt,
  )
}

/** Stable across chats, windows and identical submissions whose first response was lost. */
export async function agendaCreationKey(
  input: Omit<CreateAgentTriggerInput, 'dedupeKey'>,
  userId: string,
  teamId: string,
): Promise<string> {
  const data = new TextEncoder().encode(
    JSON.stringify([
      userId,
      teamId,
      input.targetSessionId,
      input.cronExpression,
      input.timeZone,
      input.messageTemplate,
    ]),
  )
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))

  return `agenda-preview:${Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}
