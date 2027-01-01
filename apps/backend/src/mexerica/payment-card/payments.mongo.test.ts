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
import { assertDestinations } from '../destinations/guard'
import { mcpHeldAgain } from '../destinations/mcp'

import { paymentDetails } from './details'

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

/** The AI asks to run it, as it does before every call, and the person says yes. */
async function approved(who: Who, one: Case) {
  const frames: Record<string, unknown>[] = []
  const card = answered(who, 'approved')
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

  expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'yes' } })
  const shown = (await card).payment
  const streamed = frames.find(({ type }) => type === 'tool-approval-request')?.payment

  expect(streamed).toEqual(shown)

  return shown
}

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

    expect(JSON.stringify(row!.approvalCards)).not.toMatch(/150|papelaria|4512|BRL|loja/u)
  })
})
