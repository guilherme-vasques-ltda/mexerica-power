import type { AgentInputRequest } from '../../api/agent-types'

/** What a plain question may carry; anything else needs the whole card of the Inbox. */
const PLAIN = new Set<string>([
  'id',
  'category',
  'question',
  'body',
  'options',
  'askedAt',
  'updatedAt',
  'status',
  'revision',
  'answerFiles',
  'snoozedUntil',
  'explain',
] satisfies (keyof AgentInputRequest)[])
/** Sent along by the server for its own use: no card shows them. */
const UNSEEN = new Set(['about', 'channelId', 'expiresAt', 'privateClarificationKey'])

export const isQuickQuestion = (request: AgentInputRequest) =>
  request.category === 'preference' &&
  (request.options?.length ?? 0) > 0 &&
  request.explain?.status !== 'used' &&
  Object.entries(request).every(([key, value]) => PLAIN.has(key) || UNSEEN.has(key) || !value)
