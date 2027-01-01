// What leaves a delegated step's Task is written down before it goes. When the server asks the Task
// again, by a reminder, after a stall or for another attempt, a call that would do the same outside
// waits for the person: the Agent's own word that it did not happen is not enough to do it twice.
import { createHash } from 'node:crypto'

import { getConversationBySessionId } from '@/lib/agent/db'
import { agentMessages } from '@/lib/agent/db/shared'
import { threadReminderId } from '@/lib/agent/thread-report-notice'
import { db } from '@/lib/db'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { SHOWN_COMMAND_CHARS } from '../command-guard/refusals'
import { askChatCardOutcome, defaultAccessCardDeps } from '../computer-access/access-card'
import { COMMAND_CARD_WAIT_MS } from '../computer-access/command-approval'
import { LIMIT_NOTE_ID } from '../limit-continuation/sender'
import { accountLanguage } from '../push-copy'
import { turnPauses } from '../turn-pause/store'

import { AGAIN } from './sent-copy'
import { doesAgain, leavingOf } from './sent-kind'
import { isSettled } from './step-status'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { Leaving } from './sent-kind'

/** One call that went out, or that the person refused. Neither its text nor its address is kept. */
export type SentAction = Leaving & { at: Date; tool: string; args: string; refused?: true }

/** A Task's work may go out from a thread it started, or from one of theirs. */
const DEPTH = 3
/** What was only made or drafted keeps its latest rows; what was sent, published or paid, all. */
const MINOR = ['made', 'draft']
const KEPT = 200
const TOOL_CHARS = 120
const SHOWN_CHARS = 200
const SHOWN_ITEMS = 3

/** Not the store's own handle: what the store imports checks its calls here. */
const requests = () => db().collection<BergaRequestDoc>('mexerica_berga_requests')

const NOT_AGAIN =
  'Not done: this Task may already have done this, or something like it, before it stopped, and the person did not ' +
  'approve doing it again. Do not ask again and do not do it another way. Check whether the first one went through and ' +
  'continue from there. If you cannot tell, report blocked, saying what the person should check.'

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
 * When the work last went on after a stop: the server asked the Task again, or a pause or a usage
 * limit ended. What went out before then may already be done. `caller` is the Task or its thread.
 */
async function askedAgainAt(
  userId: string,
  { step, resumedAt }: { step: StoredStep; resumedAt?: Date },
  caller: string,
): Promise<number> {
  const sessionId = { $in: [step.sessionId, caller] }
  const [asked, pause] = await Promise.all([
    agentMessages().findOne(
      {
        sessionId,
        userId,
        $or: [
          { messageId: { $regex: `^${threadReminderId(step.sessionId, '')}` } },
          { messageId: { $regex: LIMIT_NOTE_ID } },
        ],
      },
      { sort: { createdAt: -1 }, projection: { createdAt: 1 } },
    ),
    turnPauses().findOne(
      { sessionId, status: { $in: ['resuming', 'resumed'] } },
      { sort: { settledAt: -1 }, projection: { settledAt: 1 } },
    ),
  ])

  return Math.max(
    ...[
      resumedAt,
      pause?.settledAt,
      step.retriedAt,
      step.methodResumeAt,
      step.lastCrashAt,
      step.repeat?.attempts.at(-1)?.startedAt,
      asked?.createdAt,
    ].map((at) => at?.getTime() ?? 0),
  )
}

/** The open step this conversation works for. */
async function stepOf(userId: string, sessionId: string) {
  let next: string | undefined = sessionId

  for (let depth = 0; next && depth <= DEPTH; depth++) {
    const at: string = next
    const doc = await requests().findOne({
      userId,
      status: 'running',
      'steps.sessionId': at,
    })
    const step = doc?.steps.find((one) => one.sessionId === at)

    if (doc && step)
      return isSettled(step) ? undefined : { id: doc._id, step, resumedAt: doc.resumedAt }
    const conversation = await getConversationBySessionId(at)

    next = conversation?.userId === userId ? conversation.parentSessionId : undefined
  }

  return undefined
}

const SECRET =
  'secret passw passphrase senha token apikey accesskey privatekey authorization credential cookie bearer signature jwt cvv cvc securitycode creditcard cardnumber'.split(
    ' ',
  )
const SECRET_WHOLE = new Set(['card', 'pwd', 'pass', 'pin', 'otp', 'auth'])

function hides(field: string) {
  const name = field.toLowerCase().replace(/[-_]/gu, '')

  return SECRET_WHOLE.has(name) || SECRET.some((word) => name.includes(word))
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** The call as the card shows it: no secrets, and the short fields first, so a long one never hides an amount. */
function shown(tool: string, args: unknown) {
  const size = (value: unknown) => JSON.stringify(value)?.length ?? 0
  const text = JSON.stringify(args ?? {}, (key, value: unknown) => {
    if (hides(key)) return '•••'
    if (value && typeof value === 'object' && !Array.isArray(value))
      return Object.fromEntries(Object.entries(value).toSorted(([, a], [, b]) => size(a) - size(b)))
    if (Array.isArray(value) && value.length > SHOWN_ITEMS)
      return [
        ...(value as unknown[]).slice(0, SHOWN_ITEMS),
        `+${String(value.length - SHOWN_ITEMS)}`,
      ]

    return typeof value === 'string' ? cut(redactSecretsSync(value), SHOWN_CHARS) : value
  })

  return cut(`${tool} ${text}`, SHOWN_COMMAND_CHARS)
}

export const sentOnceDeps = {
  card: (who: { userId: string; sessionId: string }, line: string) =>
    askChatCardOutcome(
      who,
      {
        toolName: 'confirm_again',
        deviceId: 'again',
        access: 'command',
        line,
        phoneLine: line,
      },
      { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS },
    ),
}

/**
 * Called right before a call leaves for the outside: writes it down and answers undefined when it
 * may go, or what the Agent is told when it may not. Conversations Berga did not open pass untouched.
 */
export async function heldAgain(
  who: { userId: string; sessionId: string },
  tool: string,
  args: unknown,
): Promise<string | undefined> {
  const leaving = leavingOf(tool, args)

  if (!leaving) return undefined
  const work = await stepOf(who.userId, who.sessionId)

  if (!work) return undefined
  const { id, step } = work
  const call = {
    kind: leaving.kind,
    to: leaving.to.map((place) => hashed(step, place)),
    tool: tool.slice(0, TOOL_CHARS),
    args: hashed(step, args),
  }
  const since = await askedAgainAt(who.userId, work, who.sessionId)
  const same = (step.sent ?? []).filter((one) => doesAgain(one, call))
  const path = `steps.${String(step.index)}`
  const write = async (refused: boolean) => {
    const row: SentAction = { ...call, at: new Date(), ...(refused ? { refused: true } : {}) }
    const mine = { _id: id, [`${path}.sessionId`]: step.sessionId }
    const last = (step.sent ?? []).filter((one) => MINOR.includes(one.kind)).at(-KEPT)

    if (last && MINOR.includes(call.kind))
      await requests().updateOne(mine, {
        $pull: { [`${path}.sent`]: { kind: { $in: MINOR }, at: { $lte: last.at } } },
      })
    await requests().updateOne(mine, { $push: { [`${path}.sent`]: row } })
  }

  if (same.some((one) => one.refused && one.at.getTime() >= since)) return NOT_AGAIN
  if (same.some((one) => !one.refused && one.at.getTime() < since)) {
    const question = AGAIN[await accountLanguage(who.userId)]
    const answer = await sentOnceDeps
      .card(who, `${question} · ${shown(tool, args)}`)
      .catch(() => 'rejected' as const)

    if (answer !== 'approved') {
      await write(true)

      return NOT_AGAIN
    }
  }
  await write(false)

  return undefined
}
