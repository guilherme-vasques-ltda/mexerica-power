// Who answers a channel post the rule left open, asked to the Jev classifier (MEP-315). Every
// failure, a low score or the day's cap wakes every Bot, as without it; the usage record keeps
// numbers only, never the posts, as the point a credit debit plugs into.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { postText } from '@/lib/agent/db/channels'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { gatewayRequest } from './ai-gateway-request'
import { meterJevUse } from './metering/sources'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

export const JEV_MIN_BOTS = 3
/** More Bots than one choice can sensibly hold: every Bot wakes, unasked. */
export const JEV_MAX_BOTS = 12
const HISTORY = 8
const POST_CHARS = 400
const NAME_CHARS = 60

/**
 * The most a request may hold, in UTF-8 bytes: no token is shorter than a byte, so its byte count
 * is a ceiling on the tokens billed, and the cut posts and names always fit under it.
 */
export const JEV_MAX_BYTES = 32_000
const TIMEOUT_MS = 800
const NOBODY = 'nobody'
const EVERYONE = 'everyone'
const DAY_MS = 24 * 60 * 60 * 1000

export type JevOutcome = 'picked' | 'nobody' | 'everyone' | 'low_confidence' | 'failed' | 'capped'

export type JevUsage = {
  _id: string
  teamId: string
  /** The person whose post was classified, when a member posted it. */
  userId?: string
  channelId: string
  outcome: JevOutcome
  candidates: number
  woken: number
  inputTokens: number
  costUsd: number
  createdAt: Date
}

type Channel = Pick<AgentConversation, 'sessionId' | 'userId'> & { teamId?: string | null }
type Post = { text: string; metadata: MessageMetadata }

export const jevUsage = () => db().collection<JevUsage>('mexerica_channel_router_usage')
const counters = () =>
  db().collection<{ _id: string; usd: number; expiresAt: Date }>('mexerica_channel_router_counters')
let indexes: Promise<unknown> | undefined
const ready = () => {
  indexes ??= Promise.all([
    counters().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    jevUsage().createIndex({ teamId: 1, createdAt: -1 }),
    jevUsage().createIndex({ userId: 1, createdAt: -1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

/** The Bots to wake, or none known: then every Bot wakes. */
export async function jevPick(
  channel: Channel,
  recipients: string[],
  post: Post,
  now = new Date(),
): Promise<string[] | undefined> {
  const settings = config.mexericaChannelRouter
  const token = config.mexericaAiGateway.token

  if (
    !settings.enabled ||
    !token ||
    !channel.teamId ||
    recipients.length < JEV_MIN_BOTS ||
    recipients.length > JEV_MAX_BOTS
  )
    return undefined
  const day = now.toISOString().slice(0, 10)
  const record = (outcome: JevOutcome, woken: string[] | undefined, inputTokens: number) =>
    keep({ channel, post, candidates: recipients.length, outcome, inputTokens, now }, woken)

  const bots = await botNames(recipients)
  const options = [...bots.map(({ label }) => label), NOBODY, EVERYONE]
  const body = JSON.stringify({
    model: settings.model,
    state: await history(channel, post),
    questions: [
      {
        id: 'answer',
        type: 'choice',
        prompt: 'Which bot should answer the newest post? A post for no bot is for nobody.',
        options,
      },
    ],
  })
  const inputTokens = Buffer.byteLength(body)

  if (inputTokens > JEV_MAX_BYTES) return record('failed', undefined, 0)

  if (!(await reserve(day, costOf(inputTokens), settings.dailyUsd)))
    return record('capped', undefined, 0)
  const best = await ask(settings.url, token, body, options, channel.sessionId)

  if (!best) return record('failed', undefined, inputTokens)
  const [label, probability] = best

  if (probability < settings.minConfidence) return record('low_confidence', undefined, inputTokens)
  if (label === EVERYONE) return record('everyone', undefined, inputTokens)
  if (label === NOBODY) return record('nobody', [], inputTokens)

  const bot = bots.find((candidate) => candidate.label === label)

  return bot
    ? record('picked', [bot.sessionId], inputTokens)
    : record('failed', undefined, inputTokens)
}

/** Jev's likeliest option and its probability; none on any failure, logged. */
async function ask(
  url: string,
  token: string,
  body: string,
  options: string[],
  channelId: string,
): Promise<[string, number] | undefined> {
  try {
    const response = await gatewayRequest(url, token, body, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    if (!response.ok) throw new Error(`jev answered ${String(response.status)}`)

    return bestOption(await response.json(), options)
  } catch (error) {
    logError('mexerica.channel_router.jev_failed', error, { channel_id: channelId })

    return undefined
  }
}

/** Each Bot as one option, numbered so two Bots of one name stay apart. */
async function botNames(recipients: string[]) {
  const found = await agentConversations()
    .find({ sessionId: { $in: recipients } }, { projection: { sessionId: 1, title: 1 } })
    .toArray()
  const titles = new Map(found.map(({ sessionId, title }) => [sessionId, cut(title, NAME_CHARS)]))

  return recipients.map((sessionId, index) => ({
    sessionId,
    label: `${String(index + 1)}. ${titles.get(sessionId) || 'Bot'}`,
  }))
}

/** The channel's newest posts, oldest first, cut short: the post itself is the last. */
async function history(channel: Channel, post: Post) {
  const recent = await agentMessages()
    .find({ sessionId: channel.sessionId, userId: channel.userId })
    .sort({ index: -1 })
    .limit(HISTORY)
    .toArray()
  const earlier = recent
    .toReversed()
    .slice(0, -1)
    .map((message) =>
      line(
        parseMessageMetadata(message.metadata)?.sender.displayName ?? 'Someone',
        postText(message.parts),
      ),
    )

  return [
    'Posts in a team chat with several bots, oldest first.',
    ...earlier,
    `Newest post, ${line(post.metadata.sender.displayName || 'Someone', post.text)}`,
  ].join('\n')
}

const cut = (text: string, chars: number) => Array.from(text.trim()).slice(0, chars).join('')
const line = (name: string, text: string) =>
  `${cut(name, NAME_CHARS) || 'Someone'}: ${cut(text, POST_CHARS)}`

/** The likeliest option and its probability, from `answers[].probabilities`; none when unsure. */
export function bestOption(value: unknown, options: string[]): [string, number] | undefined {
  const answers = (value as { answers?: unknown } | null)?.answers
  const answer = Array.isArray(answers)
    ? (answers.find((item: { id?: unknown } | null) => item?.id === 'answer') as
        { probabilities?: unknown } | undefined)
    : undefined
  const probabilities = answer?.probabilities

  if (!probabilities || typeof probabilities !== 'object') return undefined
  const ranked = Object.entries(probabilities as Record<string, unknown>)
    .filter(
      (entry): entry is [string, number] =>
        options.includes(entry[0]) &&
        typeof entry[1] === 'number' &&
        entry[1] >= 0 &&
        entry[1] <= 1,
    )
    .sort((a, b) => b[1] - a[1])

  return ranked[0]
}

type Classified = {
  channel: Channel
  post: Post
  candidates: number
  outcome: JevOutcome
  inputTokens: number
  now: Date
}

async function keep(
  { channel, post, candidates, outcome, inputTokens, now }: Classified,
  woken: string[] | undefined,
): Promise<string[] | undefined> {
  const costUsd = costOf(inputTokens)
  const { sender } = post.metadata
  const id = randomUUID()

  if (inputTokens > 0)
    await meterJevUse({
      requestId: id,
      payerUserId: sender.type === 'user' ? sender.id : channel.userId,
      teamId: channel.teamId ?? null,
      model: config.mexericaChannelRouter.model,
      inputTokens,
      costUsd,
      ok: outcome !== 'failed',
      at: now,
    })

  try {
    await ready()
    await jevUsage().insertOne({
      _id: id,
      teamId: channel.teamId ?? '',
      ...(sender.type === 'user' ? { userId: sender.id } : {}),
      channelId: channel.sessionId,
      outcome,
      candidates,
      woken: woken?.length ?? candidates,
      inputTokens,
      costUsd,
      createdAt: now,
    })
  } catch (error) {
    logError('mexerica.channel_router.usage_failed', error, { channel_id: channel.sessionId })

    return undefined
  }

  return woken
}

const costOf = (inputTokens: number) =>
  (inputTokens * config.mexericaChannelRouter.usdPerMtok) / 1_000_000

/**
 * Holds the request's cost against the server's day in one atomic step, so posts at once cannot
 * pass the cap together; false when it would pass it. Jev bills input alone, known before it is
 * sent, so what is held is what it costs.
 */
async function reserve(day: string, usd: number, cap: number): Promise<boolean> {
  await ready()
  try {
    await counters().updateOne(
      { _id: day },
      { $setOnInsert: { usd: 0, expiresAt: new Date(Date.parse(day) + 2 * DAY_MS) } },
      { upsert: true },
    )
  } catch (error) {
    // Another post created the day's counter first.
    if (!isDuplicateKey(error)) throw error
  }
  const held = await counters().updateOne(
    { _id: day, usd: { $not: { $gt: cap - usd } } },
    { $inc: { usd } },
  )

  return held.matchedCount === 1
}
