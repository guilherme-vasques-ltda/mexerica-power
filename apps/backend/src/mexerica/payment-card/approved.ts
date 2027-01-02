// What is paid is what the card showed. A yes to a payment is written down with a mark of the exact
// call, and one call uses it up as it leaves. A call that is not the approved one waits for a new card,
// and so does the approved one when it comes again in the same turn.
import { agentConversations } from '@/lib/agent/db/shared'

import { turnSince } from '../berga/left-turn'
import { leavingOf } from '../berga/sent-kind'
import { PAID_ALREADY } from '../berga/sent-copy'
import { plain, shownCall } from '../berga/sent-line'
import { COMMAND_CARD_WAIT_MS } from '../computer-access/command-approval'
import { accountLanguage } from '../push-copy'

import { askPayment, heldPayment } from './ask'
import { CHANGED } from './copy'
import { hashed } from './mark'

import type { PaymentMark } from './mark'

/** `doubt`: nobody can say whether the payment it allowed was made, so the same one asks again. */
type Yes = { waitId: string; payment: PaymentMark; doubt?: boolean }

/** Longer than the card stays open, so that only a server that died leaves it to run out. */
const OPEN_MS = COMMAND_CARD_WAIT_MS + 15_000

const NOT_AS_APPROVED =
  'Not done: this payment is not the one the person approved, and they did not approve it as it is now. Do not ask again ' +
  'and do not do it another way. Tell the person what changed and wait for them.'

const NOT_TWICE =
  'Not done: this same payment already left with the yes the person gave, and they did not approve paying again. Do not ask ' +
  'again and do not do it another way. Check whether the first one went through, and tell the person.'

const ANSWER_FIRST =
  'Not done: a card about this payment, or another one of the same tool, is open and the person has not answered it. Do not ' +
  'ask again and do not do it another way. Wait for their answer.'

/** The yeses to payments of this tool in the conversation, the oldest first. */
async function yesesOf(sessionId: string, tool: string): Promise<Yes[]> {
  const row = await agentConversations().findOne(
    {
      sessionId,
      approvalCards: { $elemMatch: { 'payment.tool': { $exists: true }, decision: 'allow' } },
    },
    { projection: { approvalCards: 1 } },
  )
  const name = plain(tool)

  return (row?.approvalCards ?? []).flatMap(({ waitId, payment, decision, status, unconfirmed }) =>
    payment &&
    decision === 'allow' &&
    (status === 'finished' || unconfirmed) &&
    (payment.tool.endsWith(name) || name.endsWith(payment.tool))
      ? [{ waitId, payment, ...(unconfirmed && { doubt: true }) }]
      : [],
  )
}

/** Changes a yes only as it was read: of two calls at once, the second finds it changed and looks again. */
async function change(sessionId: string, { waitId, payment }: Yes, next: PaymentMark) {
  const { matchedCount } = await agentConversations().updateOne(
    {
      sessionId,
      approvalCards: {
        $elemMatch: {
          waitId,
          'payment.usedAt': payment.usedAt ?? { $exists: false },
          'payment.held.until': payment.held?.until ?? { $exists: false },
        },
      },
    },
    { $set: { 'approvalCards.$.payment': next } },
  )

  return matchedCount === 1
}

/**
 * Called right before a call leaves: `told` is what the Agent hears when it may not go, and `again` says
 * the person has just said yes to paying this same payment again.
 */
export async function notAsApproved(
  who: { userId: string; sessionId: string },
  tool: string,
  args: unknown,
  service?: string,
  ask = askPayment,
): Promise<{ told?: string; again?: true }> {
  if (leavingOf(tool, args)?.kind !== 'pay') return {}
  const { userId, sessionId } = who
  const call = hashed(sessionId, args)
  const same = ({ payment }: Yes) => payment.calls.includes(call)

  for (;;) {
    const yeses = await yesesOf(sessionId, tool)
    const now = new Date()
    const unused = yeses.filter(({ payment }) => !payment.usedAt)
    const mine = unused.find(same)

    if (mine) {
      if (await change(sessionId, mine, { ...mine.payment, usedAt: now })) return {}
      continue
    }
    const turn = (await turnSince(userId, sessionId)) ?? new Date(0)
    const held = yeses.find((one) => one.payment.held && (!one.payment.held.same || same(one)))
    const left = yeses.find((one) => same(one) && (one.doubt || one.payment.usedAt! > turn))
    const card = held ?? left ?? unused.at(-1)

    if (!card) return {}
    const twice = held ? held.payment.held!.same : left && (true as const)
    const no = { told: twice ? NOT_TWICE : NOT_AS_APPROVED }

    if (held && held.payment.held!.until > now) return { told: ANSWER_FIRST }
    // A no outlives its turn: the next one asks again instead of paying.
    if (held && held.payment.held!.until > turn) return no
    const waits = (until: Date): PaymentMark => ({
      ...card.payment,
      usedAt: card.payment.usedAt ?? now,
      held: { until, ...(twice && { same: twice }) },
    })
    const open = { ...card, payment: waits(new Date(now.getTime() + OPEN_MS)) }

    if (!(await change(sessionId, card, open.payment))) continue
    const words = (twice ? PAID_ALREADY : CHANGED)[await accountLanguage(userId)]
    const answer = await ask(
      who,
      shownCall(tool, args, words),
      heldPayment(tool, args, twice ? 'repeated' : 'changed', service),
    ).catch(() => 'rejected' as const)
    const { tool: name } = card.payment

    // The yes is now to this call, and this call has used it up.
    if (
      answer === 'approved' &&
      (await change(sessionId, open, { tool: name, calls: [call], usedAt: new Date() }))
    )
      return { again: twice }
    await change(sessionId, open, waits(new Date()))

    return no
  }
}
