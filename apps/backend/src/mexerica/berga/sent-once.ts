// What leaves a delegated step's Task is written down before it goes. When the server asks the Task
// again, by a reminder, after a stall or for another attempt, a call that would do the same outside
// waits for the person: the Agent's own word that it did not happen is not enough to do it twice.
import { createHash, randomUUID } from 'node:crypto'

import { getConversationBySessionId } from '@/lib/agent/db'
import { agentMessages } from '@/lib/agent/db/shared'
import { threadReminderId } from '@/lib/agent/thread-report-notice'
import { db } from '@/lib/db'

import { LIMIT_NOTE_ID } from '../limit-continuation/sender'
import { askPayment, heldPayment } from '../payment-card/ask'
import { accountLanguage } from '../push-copy'
import { turnPauses } from '../turn-pause/store'

import { onceAnswered } from './answered'
import { leftOpen, SERVER, turnSince } from './left-turn'
import { paymentOf, samePayment } from './same-payment'
import { AGAIN, PAID_ALREADY } from './sent-copy'
import { doesAgain, leavingOf } from './sent-kind'
import { shownCall } from './sent-line'
import { isSettled } from './step-status'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { Payment } from './same-payment'
import type { Leaving } from './sent-kind'

/** One call that went out, or that the person refused. Neither its text nor its address is kept. */
export type SentAction = Leaving & {
  at: Date
  tool: string
  args: string
  payment?: Payment
  refused?: true
  /** The person refused this same payment twice in one turn, and no other. */
  twice?: true
  /** The conversations it went through, from the one that made it up to the Task. */
  line?: string[]
  /** The turn of one of them was cut short after it, or the connection its answer would take. */
  cut?: true
  /** The server process it left through. */
  server?: string
  id?: string
  /** Whether its answer got back to the Agent. */
  told?: boolean
}

/** A Task's work may go out from a thread it started, or from one of theirs. */
const DEPTH = 3
/** What was only made or drafted keeps its latest rows; what was sent, published or paid, all. */
const MINOR = ['made', 'draft']
const KEPT = 200
const TOOL_CHARS = 120

/** Not the store's own handle: what the store imports checks its calls here. */
const requests = () => db().collection<BergaRequestDoc>('mexerica_berga_requests')

const NOT_AGAIN =
  'Not done: this Task may already have done this, or something like it, before it stopped, and the person did not ' +
  'approve doing it again. Do not ask again and do not do it another way. Check whether the first one went through and ' +
  'continue from there. If you cannot tell, report blocked, saying what the person should check.'

const NOT_TWICE =
  'Not done: this same payment was already requested in this conversation, and the person did not approve paying again. Do not ' +
  'ask again and do not do it another way. Check whether the first one went through and continue from there. If you cannot ' +
  'tell, report blocked, saying what the person should check. A different payment is not affected.'

const inOrder = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(inOrder)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([key, one]) => [key, inOrder(one)]),
        )
      : value

/** Tied to the step, whose key nobody can guess, so the same address reads differently elsewhere. */
const hashed = (step: StoredStep, value: unknown) =>
  createHash('sha256')
    .update(JSON.stringify([step.key, inOrder(value)]))
    .digest('hex')

/**
 * When the work last went on after a stop: the server asked again, or a pause or a usage limit
 * ended, in any conversation of `line`. What went out before then may already be done. `waiting`
 * are those whose pause nobody answered yet, where what went out is as uncertain.
 */
async function stopsOf(
  userId: string,
  { step, resumedAt }: { step: StoredStep; resumedAt?: Date },
  line: string[],
): Promise<{ since: number; waiting: Set<string> }> {
  const sessionId = { $in: line }
  const [asked, pauses] = await Promise.all([
    agentMessages().findOne(
      {
        sessionId,
        userId,
        $or: [
          ...line.map((id) => ({ messageId: { $regex: `^${threadReminderId(id, '')}` } })),
          { messageId: { $regex: LIMIT_NOTE_ID } },
        ],
      },
      { sort: { createdAt: -1 }, projection: { createdAt: 1 } },
    ),
    turnPauses()
      .find({ sessionId }, { projection: { sessionId: 1, settledAt: 1, expiresAt: 1 } })
      .toArray(),
  ])
  const now = new Date()

  const waiting = new Set(
    pauses.filter((one) => !one.settledAt && one.expiresAt > now).map((one) => one.sessionId),
  )
  const since = Math.max(
    ...[
      resumedAt,
      // One nobody answered in time ends by itself and is never marked as settled.
      ...pauses.map((one) => one.settledAt ?? (one.expiresAt <= now ? one.expiresAt : undefined)),
      step.retriedAt,
      step.methodResumeAt,
      step.lastCrashAt,
      step.repeat?.attempts.at(-1)?.startedAt,
      asked?.createdAt,
    ].map((at) => at?.getTime() ?? 0),
  )

  return { since, waiting }
}

/** The open step this conversation works for, and the conversations from it up to the Task. */
export async function stepOf(userId: string, sessionId: string) {
  let next: string | undefined = sessionId
  const line: string[] = []

  for (let depth = 0; next && depth <= DEPTH; depth++) {
    const at: string = next

    line.push(at)
    const doc = await requests().findOne({
      userId,
      status: 'running',
      'steps.sessionId': at,
    })
    const step = doc?.steps.find((one) => one.sessionId === at)

    if (doc && step)
      return isSettled(step) ? undefined : { id: doc._id, step, line, resumedAt: doc.resumedAt }
    const conversation = await getConversationBySessionId(at)

    next = conversation?.userId === userId ? conversation.parentSessionId : undefined
  }

  return undefined
}

export const sentOnceDeps = { card: askPayment }

/**
 * Called right before a call leaves for the outside: writes it down and answers undefined when it
 * may go, or what the Agent is told when it may not. Conversations Berga did not open pass untouched.
 */
export async function heldAgain(
  who: { userId: string; sessionId: string },
  tool: string,
  args: unknown,
  {
    agreed = [],
    again,
    service,
  }: {
    /** What had gone out, or been refused, when the person said yes to this same call. */
    agreed?: readonly SentAction[]
    /** The person has just said yes to paying this same payment again. */
    again?: true
    /** The connector it goes through, for the card to name. */
    service?: string
  } = {},
): Promise<string | undefined> {
  const leaving = leavingOf(tool, args)

  if (!leaving) return undefined
  const work = await stepOf(who.userId, who.sessionId)

  if (!work) return undefined
  const { id, step, line } = work
  const call = {
    kind: leaving.kind,
    to: leaving.to.map((place) => hashed(step, place)),
    tool: tool.slice(0, TOOL_CHARS),
    args: hashed(step, args),
    ...(leaving.kind === 'pay' ? { payment: paymentOf(args, (value) => hashed(step, value)) } : {}),
  }
  const same = (step.sent ?? []).filter((one) => doesAgain(one, call))
  const { since, waiting } = await stopsOf(who.userId, work, [
    ...new Set([...line, ...same.flatMap((one) => one.line ?? [])]),
  ])

  // A paused turn's own late call is still the same turn.
  waiting.delete(who.sessionId)
  const turn = call.kind === 'pay' ? await turnSince(who.userId, who.sessionId) : undefined
  const equal = (one: SentAction) =>
    one.line?.[0] === who.sessionId &&
    one.tool === call.tool &&
    (one.payment && call.payment ? samePayment(one.payment, call.payment) : one.args === call.args)
  /** The answer to the first may be lost with nobody knowing, so the same payment waits for a yes. */
  const twin = (one: SentAction) => turn !== undefined && one.at > turn && equal(one)
  const uncertain = async (one: SentAction) =>
    one.cut ||
    one.at.getTime() < since ||
    one.line?.some((id) => waiting.has(id)) ||
    (await leftOpen(who.userId, one, line))
  const path = `steps.${String(step.index)}`
  const write = async (refused?: { twice: boolean }): Promise<boolean> => {
    const rowId = randomUUID()
    const row: SentAction = {
      ...call,
      line,
      server: SERVER,
      at: new Date(),
      id: rowId,
      ...(refused ? { refused: true, ...(refused.twice ? { twice: true } : {}) } : { told: false }),
    }
    const mine = { _id: id, [`${path}.sessionId`]: step.sessionId }
    const last = (step.sent ?? []).filter((one) => MINOR.includes(one.kind)).at(-KEPT)

    if (last && MINOR.includes(call.kind))
      await requests().updateOne(mine, {
        $pull: { [`${path}.sent`]: { kind: { $in: MINOR }, at: { $lte: last.at } } },
      })
    // Two sent at once do not see each other: whoever comes second here looks again.
    const alone = turn &&
      !refused && {
        [`${path}.sent`]: {
          $not: {
            $elemMatch: {
              tool: call.tool,
              kind: call.kind,
              'line.0': who.sessionId,
              id: { $exists: true, $nin: same.map((one) => one.id) },
            },
          },
        },
      }
    const { matchedCount } = await requests().updateOne(
      { ...mine, ...alone },
      { $push: { [`${path}.sent`]: row } },
    )

    if (alone && !matchedCount && (await requests().findOne(mine))) return false
    const note = (field: 'told' | 'cut') => () =>
      requests().updateOne(
        { _id: id, [`${path}.sent.id`]: rowId },
        { $set: { [`${path}.sent.$[row].${field}`]: true } },
        { arrayFilters: [{ 'row.id': rowId }] },
      )

    if (!refused) onceAnswered(note('told'), note('cut'))

    return true
  }

  if (!again) {
    if (same.some((one) => one.refused && !one.twice && one.at.getTime() >= since)) return NOT_AGAIN
    if (same.some((one) => one.twice && twin(one))) return NOT_TWICE
  }
  let known = again ? same : agreed
  const fresh = same.filter((one) => !known.some(({ id }) => id && id === one.id))
  const sent = fresh.filter((one) => !one.refused)
  const doubtful = (await Promise.all(sent.map(uncertain))).some(Boolean)
  // A no outlives its turn: the next one asks again instead of paying.
  const twice = sent.some(twin) || fresh.some((one) => one.twice && equal(one))

  if (doubtful || twice) {
    const language = await accountLanguage(who.userId)
    const answer = await sentOnceDeps
      .card(
        who,
        twice
          ? shownCall(tool, args, PAID_ALREADY[language])
          : `${AGAIN[language]} · ${shownCall(tool, args)}`,
        call.kind === 'pay'
          ? heldPayment(tool, args, twice ? 'repeated' : 'again', service)
          : undefined,
      )
      .catch(() => 'rejected' as const)

    if (answer !== 'approved') {
      await write({ twice: !doubtful })

      return doubtful ? NOT_AGAIN : NOT_TWICE
    }
    known = same
  }

  return (await write()) ? undefined : heldAgain(who, tool, args, { agreed: known, service })
}
