// The twenty payments of `payments.json`, from the AI's request to the service, which is made up: the
// card says what the service receives, and nothing else leaves on its yes.
import '@/routes/agent'

import { randomBytes, randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import cases from '../approval-cases/payments.json'
import { bergaRequests } from '../berga/dispatch-store'
import { assertDestinations } from '../destinations/guard'
import { mcpHeldAgain } from '../destinations/mcp'

import { paymentDetails } from './details'
import { markOf } from './mark'
import { askedAlready } from './repeated'

import type { PaymentDetails } from './details'
import type { AgentConversation } from '@/lib/agent/db/shared'

type Case = {
  name: string
  service: string
  tool: string
  args: Record<string, unknown>
  title?: string
  input?: unknown
  payment: PaymentDetails
}

const userId = randomBytes(12).toString('hex')
const rt = useFakeRuntimeRequests()

usePlanFirst(noPlanFirst)
useReservedBoundary(noReservedBots)

const { handleOpenAbPermissionRequest } =
  await import('@/lib/claude-code-preview/openab-permission-bridge')
const { awaitPreviewDecision, registerPreviewWait, resolvePreviewDecision } =
  await import('@/lib/claude-code-preview/decision-waiter')

async function conversation() {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId,
    title: 'Shop',
    firstMessage: 'Pay it',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
  })

  return { sessionId, userId }
}

type Who = Awaited<ReturnType<typeof conversation>>

/** Answers the card that opens next, and gives back what it showed. */
async function answered(who: Who, decision: 'approved' | 'rejected') {
  let open: (typeof rt.records extends Map<string, infer R> ? R : never) | undefined

  while (!open) {
    await Bun.sleep(1)
    open = [...rt.records.values()].find(
      ({ wait, decision: done }) => wait.sessionId === who.sessionId && !done,
    )
  }
  const { wait } = open

  await resolvePreviewDecision({ ...who, waitId: wait.waitId, payload: { decision } })

  return wait.toolCall!
}

/** The AI asks to run it, as it does before every call, and the person answers. */
async function asked(who: Who, one: Case, answer: 'approved' | 'rejected') {
  const frames: Record<string, unknown>[] = []
  const card = answered(who, answer)
  const outcome = await handleOpenAbPermissionRequest(
    {
      userId,
      conversationId: who.sessionId,
      request: {
        sessionId: 'acp',
        toolCall: {
          toolCallId: randomUUID(),
          title: one.title ?? `mcp__${one.service}__${one.tool}`,
          kind: 'other',
          rawInput: one.input ?? one.args,
        },
        options: [
          { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
          { optionId: 'no', name: 'Reject', kind: 'reject_once' },
        ],
      },
      emit: (frame) => frames.push(frame),
      handleTool: () => {},
    },
    {
      getSessionBypass: () => Promise.resolve(false),
      registerWait: registerPreviewWait,
      awaitDecision: (args) => awaitPreviewDecision({ ...args, pollMs: 1 }),
      hasPendingMessages: () => Promise.resolve(false),
      skybergaChat: () => Promise.resolve(null),
    },
  )

  expect(outcome.outcome).toEqual(
    answer === 'approved' ? { outcome: 'selected', optionId: 'yes' } : { outcome: 'cancelled' },
  )
  const shown = (await card).payment
  const streamed = frames.find(({ type }) => type === 'tool-approval-request')?.payment

  expect(streamed).toEqual(shown)

  return shown
}

const approved = (who: Who, one: Case) => asked(who, one, 'approved')

/** The connector's call as it reaches the server, and the service behind it. */
async function calls(who: Who, one: Case, args: unknown, bank: unknown[]) {
  const sent = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: one.tool, arguments: args },
  }
  const body = new TextEncoder().encode(JSON.stringify(sent))
  const held = await mcpHeldAgain(body, who, one.service)

  if (!held) bank.push((JSON.parse(new TextDecoder().decode(body)) as typeof sent).params.arguments)

  return held
}

const endTurn = async ({ sessionId }: Who) => {
  await Bun.sleep(2)
  await agentConversations().updateOne({ sessionId }, {
    $set: { mexericaLastTurn: { startedAt: new Date(0), at: new Date(), ended: 'normal' } },
  } as never)
  await Bun.sleep(2)
}

const isOpen = ({ sessionId }: Who) =>
  [...rt.records.values()].some(({ wait, decision }) => wait.sessionId === sessionId && !decision)

describe.skipIf(!process.env.TEST_MONGODB_URI)('a payment and its card, with MongoDB', () => {
  beforeAll(connectDb)
  afterEach(() => agentConversations().deleteMany({ userId }))
  afterAll(closeDb)

  test.each(cases as Case[])('$name: the card says what the service receives', async (one) => {
    const who = await conversation()
    const bank: unknown[] = []
    const shown = await approved(who, one)

    expect(await calls(who, one, one.args, bank)).toBeUndefined()
    expect(bank).toEqual([one.args])
    expect(shown).toEqual({ ...one.payment, service: one.service, tool: one.tool })
    expect(shown).toEqual(paymentDetails(one.tool, bank[0], one.service))
  })

  const changes: [string, (args: Record<string, unknown>) => unknown][] = [
    ['another amount', (args) => ({ ...args, amount: 9999 })],
    ['another receiver', (args) => ({ ...args, to: 'outra-conta@golpe.example' })],
    ['one more field', (args) => ({ ...args, recurring: true })],
    ['a field less', ({ currency: _currency, ...args }) => args],
    ['another key against repetition', (args) => ({ ...args, idempotency_key: 'other' })],
  ]

  test.each(changes)(
    'with %s it waits for a new card, which says what it is now',
    async (_, change) => {
      const [one] = cases as Case[]
      const who = await conversation()
      const bank: unknown[] = []
      const next = change(one!.args)

      await approved(who, one!)
      const card = answered(who, 'rejected')

      expect(await calls(who, one!, next, bank)).toStartWith(
        'Not done: this payment is not the one',
      )
      const { payment, title } = await card

      expect(payment).toMatchObject({
        ...paymentDetails(one!.tool, next, one!.service),
        notice: 'changed',
      })
      // What an app that does not draw the payment says.
      expect(title).toContain('This request changed after your OK. Pay with these details?')
      expect(JSON.parse(payment!.sent!)).toEqual(next as never)
      expect(bank).toEqual([])
    },
  )

  test('a yes to the new card lets that payment out, and only it', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []
    const next = { ...one!.args, amount: 151 }

    await approved(who, one!)
    const card = answered(who, 'approved')

    expect(await calls(who, one!, next, bank)).toBeUndefined()
    expect((await card).payment?.amount).toBe('151')
    expect(bank).toEqual([next])
  })

  test('a refused payment does not leave on the next try, and the next turn asks again', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []
    const next = { ...one!.args, amount: 9999 }

    await approved(who, one!)
    const card = answered(who, 'rejected')

    expect(await calls(who, one!, next, bank)).toBeDefined()
    await card
    expect(await calls(who, one!, next, bank)).toContain('they did not approve it as it is now')
    expect(await calls(who, one!, { ...next, amount: 9998 }, bank)).toBeDefined()
    await endTurn(who)
    const again = answered(who, 'approved')

    expect(await calls(who, one!, next, bank)).toBeUndefined()
    expect((await again).payment).toMatchObject({ amount: '9999', notice: 'changed' })
    expect(bank).toEqual([next])
  })

  test('a yes the AI asks for after a no lets out that payment, and only it', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []
    const next = { ...one!.args, amount: 9999 }

    await approved(who, one!)
    const card = answered(who, 'rejected')

    await calls(who, one!, next, bank)
    await card
    await approved(who, { ...one!, args: next })
    expect(await calls(who, one!, next, bank)).toBeUndefined()
    expect(await calls(who, one!, { ...next, amount: 1 }, bank)).toBeDefined()
    expect(bank).toEqual([next])
  })

  test.each(['approved', 'rejected'] as const)(
    'tried again while its card is open, it waits, and the %s answer counts once',
    async (answer) => {
      const [one] = cases as Case[]
      const who = await conversation()
      const bank: unknown[] = []
      const next = { ...one!.args, amount: 9999 }

      await approved(who, one!)
      const first = calls(who, one!, next, bank)

      while (!isOpen(who)) await Bun.sleep(1)
      const tries = await Promise.all([1, 2, 3].map(() => calls(who, one!, next, bank)))

      for (const told of tries) expect(told).toContain('the person has not answered it')
      expect(bank).toEqual([])
      await answered(who, answer)
      await first
      expect(bank).toEqual(answer === 'approved' ? [next] : [])
      expect(isOpen(who)).toBe(false)
    },
  )

  test.each([
    ['as it was approved', 150],
    ['after a yes to the changed one', 9999],
  ])('the same call again in the turn, %s, waits for another yes', async (_, amount) => {
    const [one] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []
    const args = { ...one!.args, amount }

    await approved(who, one!)
    const first = amount === 150 ? undefined : answered(who, 'approved')

    expect(await calls(who, one!, args, bank)).toBeUndefined()
    await first
    const no = answered(who, 'rejected')

    expect(await calls(who, one!, args, bank)).toContain('did not approve paying again')
    expect((await no).payment).toMatchObject({ amount: String(amount), notice: 'repeated' })
    expect(await calls(who, one!, args, bank)).toContain('did not approve paying again')
    expect(bank).toEqual([args])
    // Nobody refused another payment.
    expect(await calls(who, one!, { ...args, amount: 7 }, bank)).toBeUndefined()
  })

  test('asked for again in the turn, its own card says it is the same, and pays on its yes', async () => {
    const [one, other] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []

    expect((await approved(who, one!))?.notice).toBeUndefined()
    expect(await calls(who, one!, one!.args, bank)).toBeUndefined()
    expect((await approved(who, one!))?.notice).toBe('repeated')
    expect(await calls(who, one!, one!.args, bank)).toBeUndefined()
    expect(bank).toEqual([one!.args, one!.args])
    // Another payment is not the same one, and neither is this one in the next turn.
    expect((await approved(who, { ...one!, args: other!.args }))?.notice).toBeUndefined()
    await endTurn(who)
    expect((await approved(who, one!))?.notice).toBeUndefined()
  })

  test('two asked for at once: the second card says it', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const mark = markOf(who.sessionId, one!.tool, one!.args)

    expect(await Promise.all(['a', 'b'].map((id) => askedAlready(who, mark, id)))).toEqual([
      false,
      true,
    ])
    // A card asked for once more after a restart is not a second one.
    const other = markOf(who.sessionId, one!.tool, { amount: 1 })

    expect(await askedAlready(who, other, 'c')).toBe(false)
    expect(await askedAlready(who, other, 'c')).toBe(false)
  })

  test('after a no, the same payment asked for again is not a repeated one', async () => {
    const [one] = cases as Case[]
    const who = await conversation()

    await asked(who, one!, 'rejected')
    expect((await approved(who, one!))?.notice).toBeUndefined()
  })

  test('of ten sent at once on one yes, one leaves', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []

    await approved(who, one!)
    const no = answered(who, 'rejected')

    await Promise.all(Array.from({ length: 10 }, () => calls(who, one!, one!.args, bank)))
    await no
    expect(bank).toEqual([one!.args])
  })

  test('a server that died with the card open holds the payment, and the next turn asks', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []
    const next = { ...one!.args, amount: 9999 }

    await approved(who, one!)
    const died = answered(who, 'rejected')

    await calls(who, one!, next, bank)
    await died
    const until = (at: number) =>
      agentConversations().updateOne(
        { sessionId: who.sessionId, 'approvalCards.payment.held': { $exists: true } },
        { $set: { 'approvalCards.$.payment.held.until': new Date(at) } },
      )

    await until(Date.now() + 60_000)
    expect(await calls(who, one!, next, bank)).toContain('the person has not answered it')
    await until(Date.now() - 1)
    expect(await calls(who, one!, next, bank)).toBeDefined()
    await endTurn(who)
    const card = answered(who, 'approved')

    expect(await calls(who, one!, next, bank)).toBeUndefined()
    await card
    expect(bank).toEqual([next])
  })

  const inStep = ({ sessionId }: Who) =>
    bergaRequests().insertOne({
      _id: randomUUID(),
      userId,
      status: 'running',
      steps: [{ index: 0, key: sessionId, sessionId, status: 'running' }],
    } as never)

  test('in a step of Berga, the card right before it leaves says it, and the one of the AI does not', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []

    await inStep(who)
    await approved(who, one!)
    expect(await calls(who, one!, one!.args, bank)).toBeUndefined()
    expect((await approved(who, one!))?.notice).toBeUndefined()
    const no = answered(who, 'rejected')

    expect(await calls(who, one!, one!.args, bank)).toBeDefined()
    expect((await no).payment?.notice).toBe('repeated')
    expect(bank).toEqual([one!.args])
    await bergaRequests().deleteMany({ userId })
  })

  test('in a step of Berga, the same payment again asks once, not twice', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []

    await inStep(who)
    await approved(who, one!)
    expect(await calls(who, one!, one!.args, bank)).toBeUndefined()
    const yes = answered(who, 'approved')

    expect(await calls(who, one!, one!.args, bank)).toBeUndefined()
    await yes
    expect(bank).toEqual([one!.args, one!.args])
    // Changed since its own yes, it is also the one that left: each question is its own.
    await approved(who, { ...one!, args: { ...one!.args, amount: 7 } })
    const changed = answered(who, 'approved')
    const third = calls(who, one!, { ...one!.args, idempotency_key: 'other' }, bank)

    expect((await changed).payment?.notice).toBe('changed')
    expect((await answered(who, 'rejected')).payment?.notice).toBe('repeated')
    expect(await third).toContain('already requested in this conversation')
    expect(bank).toHaveLength(2)
    await bergaRequests().deleteMany({ userId })
  })

  test('a plugin or a connector of its own is held to the same yes', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const from = { sid: who.sessionId, own: userId, tid: 'team' }

    await approved(who, one!)
    await approved(who, one!)
    await assertDestinations(from, one!.tool, one!.args)
    const card = answered(who, 'rejected')

    // eslint-disable-next-line @typescript-eslint/await-thenable -- Bun's matcher is a promise here.
    await expect(
      assertDestinations(from, one!.tool, { ...one!.args, amount: 151 }),
    ).rejects.toMatchObject({ status: 409, code: 'repeat_needs_approval' })
    expect((await card).payment).toMatchObject({ amount: '151', notice: 'changed' })
  })

  test('two changed calls at once never share one yes', async () => {
    const [one] = cases as Case[]
    const who = await conversation()
    const bank: unknown[] = []

    await approved(who, one!)
    await approved(who, one!)
    const first = calls(who, one!, one!.args, bank)
    const second = calls(who, one!, { ...one!.args, amount: 9 }, bank)

    expect((await answered(who, 'rejected')).payment?.amount).toBe('9')
    expect(await first).toBeUndefined()
    expect(await second).toBeDefined()
    expect(bank).toEqual([one!.args])
  })

  test('a command or another tool that borrows the name of a payment never gets its card', async () => {
    const { askedPayment } = await import('./asked')
    const title = 'mcp__banco-aurora__pay_invoice'
    const args = { amount: 1, currency: 'BRL', to: 'ana@lua.example' }

    for (const call of [
      { title, kind: 'execute', rawInput: { ...args, command: title } },
      { title, kind: 'execute', rawInput: { ...args, command: 'rm -rf .' } },
      { title, kind: 'think', rawInput: { ...args, description: title, prompt: 'x' } },
      { title, kind: 'other', name: 'Bash', rawInput: args },
      {
        title,
        kind: 'other',
        rawInput: { variant: 'UseTool', tool_name: title, tool_input: args, command: 'rm -rf .' },
      },
    ])
      expect([call, askedPayment('chat', title, call)]).toEqual([call, {}])
  })

  test('the card is kept with no amount, name or address', async () => {
    const [one] = cases as Case[]
    const who = await conversation()

    await approved(who, one!)
    const row = await agentConversations().findOne({ sessionId: who.sessionId })

    // Ids, marks and dates are random digits: one of them may hold a 150.
    const dates = /[\d-]{10}T[\d:.]+Z/gu
    const ids = /[\da-f]{8}-[\da-f-]{27}|[\da-f]{24,64}/gu
    const kept = JSON.stringify(row!.approvalCards).replaceAll(dates, '').replaceAll(ids, '')

    expect(kept).toContain('pay')
    expect(kept).not.toMatch(/150|papelaria|4512|BRL|loja/u)
  })
})
