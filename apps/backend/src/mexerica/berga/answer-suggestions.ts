// Berga suggests the answer a person already gave to the same open question (MEP-1575). The answer is
// kept on the closed question itself, only when its owner gave it in a signed-in app, and is only ever
// suggested back to them: nothing here answers a question.
import { createHash } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { hasUnsafeDraftText } from './autopilot-auto-policy'

import type { AgentConversation } from '@/lib/agent/db'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { DecisionAnswer } from '@/lib/agent/decision-channel-reply'

const MAX_ANSWER_CHARS = 280
const MAX_CONVERSATIONS = 100

/** A person's own answer, kept on the question it closed. */
export type StatedAnswer = {
  key: string
  by: string
  choices?: string[]
  text?: string
  at: Date
  /** The rest of the card, so the person may later keep this answer. */
  card?: Pick<InputRequest, 'body' | 'options' | 'multiSelect'>
  /** The person asked not to be offered it again. */
  muted?: true
}

export type AnswerSuggestion = {
  /** The earlier question the answer comes from, and the conversation it was asked in. */
  requestId: string
  sessionId: string
  title?: string
  question: string
  choices?: string[]
  text?: string
  answeredAt: string
}

// Anything else on a request (a secret, a connection, a desktop, a plan, a Plugins or settings card,
// several questions, files) makes it more than a plain preference, future card kinds included.
const PLAIN_FIELDS = new Set([
  'id',
  'category',
  'question',
  'body',
  'options',
  'multiSelect',
  'about',
  'channelId',
  'status',
  'askedAt',
  'updatedAt',
  'snoozedUntil',
  'expiresAt',
  'revision',
  'slackMessages',
  'slackPublishPending',
  'explain',
])

// The key is stored, so its order must not follow the machine's language.
const byCodeUnit = (a: string, b: string) => Number(a > b) - Number(a < b)

const present = (value: unknown) =>
  value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0)

function unsafe(texts: readonly string[]): boolean {
  return texts.some((text) => hasUnsafeDraftText(text) || redactSecretsSync(text) !== text)
}

/** Which question this is, or null when its answer must always come from the person. */
export function suggestionKey(request: InputRequest): string | null {
  if (request.category !== 'preference') return null
  if (Object.entries(request).some(([field, value]) => !PLAIN_FIELDS.has(field) && present(value)))
    return null
  const options = [...(request.options ?? [])].sort(byCodeUnit)

  if (unsafe([request.question, ...options])) return null
  const words = request.question.normalize('NFKC').toLowerCase().split(/\s+/u).filter(Boolean)
  let question = words.join(' ')

  while (/[ .?!:]$/u.test(question)) question = question.slice(0, -1)

  return createHash('sha256')
    .update(JSON.stringify([question, options, request.multiSelect === true]), 'utf8')
    .digest('hex')
}

/** The part of an answer worth keeping: options still on the card, or short words with no secret. */
export function plainAnswer(
  request: InputRequest,
  answer: DecisionAnswer,
): Pick<StatedAnswer, 'choices' | 'text'> | null {
  const { choices = [], text } = answer

  if (answer.questions) return null
  if (choices.length > 0)
    return !text && choices.every((choice) => request.options?.includes(choice))
      ? { choices: [...choices].sort(byCodeUnit) }
      : null

  return text && text.length <= MAX_ANSWER_CHARS && !unsafe([text]) ? { text } : null
}

let indexed: Promise<unknown> | undefined

/** Made before the first answer is kept, so the lookup never reads a person's whole history. */
function ensureIndex(): Promise<unknown> {
  indexed ??= agentConversations()
    .createIndex(
      { userId: 1, teamId: 1, 'closedInputRequests.stated.key': 1 },
      { partialFilterExpression: { 'closedInputRequests.stated.key': { $exists: true } } },
    )
    .catch((error: unknown) => {
      indexed = undefined
      logError('berga.answer_suggestion.index_failed', error)
    })

  return indexed
}

export const sameAnswer = (
  a: Pick<StatedAnswer, 'choices' | 'text'>,
  b: Pick<StatedAnswer, 'choices' | 'text'>,
) => JSON.stringify([a.choices, a.text]) === JSON.stringify([b.choices, b.text])

type Scope = { userId: string; teamId: string }
type Stated = Omit<AnswerSuggestion, 'answeredAt'> & { stated: StatedAnswer }

/** This person's own answers to that question in this team, newest first. */
async function statedAnswers({ userId, teamId }: Scope, key: string): Promise<Stated[]> {
  const conversations = await agentConversations()
    .find(
      { userId, teamId, 'closedInputRequests.stated.key': key },
      { projection: { sessionId: 1, title: 1, closedInputRequests: 1 } },
    )
    .sort({ lastActiveAt: -1 })
    .limit(MAX_CONVERSATIONS)
    .toArray()

  return conversations
    .flatMap(({ sessionId, title, closedInputRequests = [] }) =>
      closedInputRequests.flatMap(({ id, question, stated }) =>
        stated?.key === key && stated.by === userId
          ? [{ requestId: id, sessionId, title, question, stated }]
          : [],
      ),
    )
    .sort((a, b) => b.stated.at.getTime() - a.stated.at.getTime())
}

/**
 * Keeps what the owner just answered on the question it closed. The answer is already delivered, so
 * a failure here only costs a later suggestion.
 */
export async function rememberAnswer(
  conversation: AgentConversation,
  requestId: string,
  answer: DecisionAnswer,
  now = new Date(),
): Promise<void> {
  try {
    const { sessionId, userId, teamId } = conversation
    const request = conversation.inputRequests?.find((entry) => entry.id === requestId)
    const key = request && suggestionKey(request)
    const said = request && plainAnswer(request, answer)

    if (!teamId || !key || !said) return
    await ensureIndex()
    const muted = (await statedAnswers({ userId, teamId }, key)).some(({ stated }) => stated.muted)
    const { body, options, multiSelect } = request
    const card = { body, options, multiSelect }
    const stated: StatedAnswer = {
      key,
      by: userId,
      ...said,
      at: now,
      card,
      ...(muted && { muted }),
    }

    await agentConversations().updateOne(
      { sessionId, userId, closedInputRequests: { $elemMatch: { id: requestId } } },
      { $set: { 'closedInputRequests.$.stated': stated } },
    )
  } catch (error) {
    logError('berga.answer_suggestion.remember_failed', error, { request_id: requestId })
  }
}

/** Keep silence and disagreement distinct from an empty history for additional sources. */
export async function suggestionHistory(conversation: AgentConversation, requestId: string) {
  const { userId, teamId } = conversation
  const request = conversation.inputRequests?.find((entry) => entry.id === requestId)
  const key = request?.status === 'open' ? suggestionKey(request) : null

  if (!teamId || !key || !request) return null
  const answers = await statedAnswers({ userId, teamId }, key)
  const [last, previous] = answers
  const blocked =
    answers.some(({ stated }) => stated.muted) ||
    Boolean(last && previous && !sameAnswer(last.stated, previous.stated))

  if (!last || blocked) return { key, request, blocked, suggestion: null }
  const { stated, ...source } = last
  const suggestion: AnswerSuggestion = {
    ...source,
    ...(stated.choices ? { choices: stated.choices } : { text: stated.text }),
    answeredAt: stated.at.toISOString(),
  }

  return { key, request, blocked, suggestion }
}

export async function suggestAnswer(conversation: AgentConversation, requestId: string) {
  return (await suggestionHistory(conversation, requestId))?.suggestion ?? null
}

/** The suggestion a person confirmed, when it is still the one the server makes; null otherwise. */
export async function confirmedSuggestion(
  conversation: AgentConversation,
  requestId: string,
  sourceId: string,
  answer: DecisionAnswer,
): Promise<AnswerSuggestion | null> {
  const suggestion = await suggestAnswer(conversation, requestId)
  const request = conversation.inputRequests?.find((entry) => entry.id === requestId)
  const said = request && plainAnswer(request, answer)

  return suggestion?.requestId === sourceId && said && sameAnswer(suggestion, said)
    ? suggestion
    : null
}

/** Stops or resumes suggesting an answer to this question; false when nothing was ever kept for it. */
export async function muteSuggestion(
  conversation: AgentConversation,
  requestId: string,
  muted: boolean,
): Promise<boolean> {
  const { userId, teamId } = conversation
  const open = conversation.inputRequests?.find((entry) => entry.id === requestId)
  // Undone after the question was answered, it is found among the closed ones.
  const key = open
    ? suggestionKey(open)
    : conversation.closedInputRequests?.find((entry) => entry.id === requestId)?.stated?.key

  if (!teamId || !key) return false
  const field = 'closedInputRequests.$[entry].stated.muted'
  const result = await agentConversations().updateMany(
    { userId, teamId, 'closedInputRequests.stated.key': key },
    muted ? { $set: { [field]: true } } : { $unset: { [field]: '' } },
    { arrayFilters: [{ 'entry.stated.key': key, 'entry.stated.by': userId }] },
  )

  return result.matchedCount > 0
}
