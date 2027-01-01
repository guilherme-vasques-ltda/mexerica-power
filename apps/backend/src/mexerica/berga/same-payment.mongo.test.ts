// The same payment twice in one turn waits for the person, against a real MongoDB.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { bergaRequests } from './dispatch-store'
import { PAID_ALREADY } from './sent-copy'
import { heldAgain, sentOnceDeps } from './sent-once'

import type { CardOutcome } from '../computer-access/access-card'

const USER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const realCard = sentOnceDeps.card
const lines: string[] = []
const answers = (outcome: CardOutcome) => {
  sentOnceDeps.card = async (_who, line) => {
    lines.push(line)

    return outcome
  }
}
const bill = { notes: 'x'.repeat(900), amount: 50, currency: 'BRL', to: 'sol@acme.test' }

async function open() {
  const sessionId = crypto.randomUUID()
  const now = new Date()

  await agentConversations().insertOne({
    sessionId,
    userId: USER,
    teamId: TEAM,
    createdAt: now,
    lastActiveAt: now,
  } as never)
  await bergaRequests().insertOne({
    _id: crypto.randomUUID(),
    userId: USER,
    teamId: TEAM,
    status: 'running',
    steps: [{ index: 0, key: sessionId, sessionId, status: 'running' }],
  } as never)

  return { userId: USER, sessionId }
}

const endTurn = async (sessionId: string) => {
  await Bun.sleep(2)
  await agentConversations().updateOne({ sessionId }, {
    $set: { mexericaLastTurn: { startedAt: new Date(0), at: new Date(), ended: 'normal' } },
  } as never)
  await Bun.sleep(2)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the same payment in one turn', () => {
  beforeAll(connectDb)
  afterEach(async () => {
    lines.length = 0
    sentOnceDeps.card = realCard
    await bergaRequests().deleteMany({ userId: USER })
    await agentConversations().deleteMany({ userId: USER })
  })
  afterAll(closeDb)

  test('asks, with how much and to whom first and the words in sight', async () => {
    answers('approved')
    const who = await open()

    expect(await heldAgain(who, 'pay_invoice', bill)).toBeUndefined()
    expect(await heldAgain(who, 'pay_invoice', { ...bill })).toBeUndefined()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toStartWith(
      `"amount":50 "currency":"BRL" "to":"sol@acme.test" · ${PAID_ALREADY.en} · pay_invoice`,
    )
  })

  test('a no holds that one, the next turn asks again, and no other payment waits', async () => {
    answers('rejected')
    const who = await open()

    await heldAgain(who, 'pay_invoice', bill)
    expect(await heldAgain(who, 'pay_invoice', bill)).toContain(
      'already requested in this conversation',
    )
    expect(await heldAgain(who, 'pay_invoice', bill)).toContain(
      'already requested in this conversation',
    )
    expect(await heldAgain(who, 'pay_invoice', { ...bill, amount: 51 })).toBeUndefined()
    expect(lines).toHaveLength(1)
    await endTurn(who.sessionId)
    expect(await heldAgain(who, 'pay_invoice', bill)).toContain('Not done')
    answers('approved')
    await endTurn(who.sessionId)
    expect(await heldAgain(who, 'pay_invoice', bill)).toBeUndefined()
    expect(lines).toHaveLength(3)
  })

  test('the next turn asks nothing when nobody had refused it', async () => {
    answers('rejected')
    const who = await open()

    for (let turn = 0; turn < 2; turn++) {
      expect(await heldAgain(who, 'pay_invoice', bill)).toBeUndefined()
      await endTurn(who.sessionId)
    }
    expect(lines).toEqual([])
  })

  test('of ten sent at once, one goes out without the person', async () => {
    answers('rejected')
    const who = await open()
    const all = await Promise.all(
      Array.from({ length: 10 }, () => heldAgain(who, 'pay_invoice', bill)),
    )

    expect(all.filter((held) => held === undefined)).toHaveLength(1)
  })

  test('a new key against repetition changes nothing, one after the other or at once', async () => {
    answers('rejected')
    const who = await open()
    const pay = (key: number) =>
      heldAgain(who, 'pay_invoice', { ...bill, idempotency_key: key, requested_at: key })

    expect(await pay(1)).toBeUndefined()
    expect(await pay(2)).toContain('already requested in this conversation')
    expect(lines).toHaveLength(1)
    const other = await open()
    const all = await Promise.all(
      Array.from({ length: 10 }, (_, key) =>
        heldAgain(other, 'pay_invoice', { ...bill, idempotency_key: key }),
      ),
    )

    expect(all.filter((held) => held === undefined)).toHaveLength(1)
  })

  test('one yes is enough when other payments go out while the card is open', async () => {
    const who = await open()

    // The second round has a no from the turn before, which the yes settles too.
    for (const refusedBefore of [false, true]) {
      if (refusedBefore) {
        answers('rejected')
        expect(await heldAgain(who, 'pay_invoice', bill)).toContain('Not done')
        await endTurn(who.sessionId)
      } else await heldAgain(who, 'pay_invoice', bill)
      lines.length = 0
      sentOnceDeps.card = async (_who, line) => {
        lines.push(line)
        const to = `p${String(lines.length)}-${String(refusedBefore)}@acme.test`

        if (lines.length < 5) await heldAgain(who, 'pay_invoice', { ...bill, to })

        return 'approved'
      }
      expect(await heldAgain(who, 'pay_invoice', { ...bill, idempotency_key: 'b' })).toBeUndefined()
      expect(lines).toHaveLength(1)
    }
  })

  test('the same one going out while the card is open asks again', async () => {
    const who = await open()

    await heldAgain(who, 'pay_invoice', bill)
    sentOnceDeps.card = async (_who, line) => {
      lines.push(line)
      if (lines.length === 1) await heldAgain(who, 'pay_invoice', bill)

      return 'approved'
    }
    expect(await heldAgain(who, 'pay_invoice', bill)).toBeUndefined()
    expect(lines).toHaveLength(3)
  })

  test('ten different ones sent at once all go out', async () => {
    answers('rejected')
    const who = await open()
    const all = await Promise.all(
      Array.from({ length: 10 }, (_, invoice) =>
        heldAgain(who, 'pay_invoice', { ...bill, invoice, idempotency_key: invoice }),
      ),
    )

    expect(all).toEqual(Array.from({ length: 10 }, () => undefined))
    expect(lines).toEqual([])
  })

  test('messages and posts are left as they were', async () => {
    answers('rejected')
    const who = await open()

    for (const tool of ['send_email', 'publish_post'])
      for (let time = 0; time < 2; time++) expect(await heldAgain(who, tool, bill)).toBeUndefined()
    expect(lines).toEqual([])
  })
})
