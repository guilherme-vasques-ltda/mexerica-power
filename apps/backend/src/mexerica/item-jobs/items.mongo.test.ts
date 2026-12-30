// MEP-1783 against a real MongoDB: two calls at once open one job, a run stops at its limit, and what
// failed or was cut off is tried again. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { clearConversationPreviewTurn } from '@/lib/agent/db/conversations-runtime'
import { agentConversations } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { delegationThreadId } from '@/lib/agent/delegation-thread-id'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { MAX_JOBS_PER_RUN, OPENING_LEASE_MS, itemId } from './item'
import { askAgain, listItems } from './routes'
import { activeItemRuns, withItemJobs } from './run'
import {
  eraseTriggerItemsOf,
  noteItemJobFailed,
  setupTriggerItemIndexes,
  triggerItems,
} from './store'
import { itemJobToolModule } from './tool'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const sessionId = randomUUID()
const _id = new ObjectId()
const triggerId = _id.toHexString()
const itemScope = { triggerId, sessionId, userId, teamId }
const other = new ObjectId()

const opened: Record<string, unknown>[] = []
let refuse: string | undefined
const jobs: PreviewToolModule = {
  definitions: [
    { name: 'create_thread', inputSchema: { type: 'object', properties: { title: {} } } },
  ],
  handlers: () => ({
    create_thread: async (args) => {
      if (refuse) return toolError(refuse)
      opened.push(args as Record<string, unknown>)
      const { requestId } = args as { requestId?: string }
      const threadId = requestId
        ? delegationThreadId({ userId, teamId, sessionId, locale: 'pt-BR' }, requestId)
        : randomUUID()

      await agentConversations().insertOne({
        ...conversation,
        sessionId: threadId,
        parentSessionId: sessionId,
      })

      return toolResult({ status: 'started', threadId })
    },
  }),
}

const conversation = {
  sessionId,
  teamId,
  userId,
  title: 'Loja',
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
}

const ctx = (turnKey: string) =>
  ({ sessionId, teamId, userId, turnKey, locale: 'pt-BR' }) as PreviewToolContext

const fire = (id: ObjectId, message: string) => ({
  id: message,
  metadata: systemSender(`trigger:${id.toHexString()}`, 'Pedidos'),
})

/** Starts a run: the turn's context, and its tools. */
async function run(fires = [fire(_id, randomUUID())], origin = 'trigger') {
  const turnKey = randomUUID()

  await agentConversations().updateOne(
    { sessionId },
    { $set: { claudeCodePreviewContext: { activeTurnKey: turnKey } } },
  )
  const lead = await withItemJobs(undefined, { sessionId, teamId, turnKey }, origin, fires)
  const module = await itemJobToolModule(ctx(turnKey), jobs)
  const tools = module.handlers(ctx(turnKey))
  const call = async (name: string, args: Record<string, unknown>) => {
    const answer = (await tools[name]!(args)) as {
      isError?: boolean
      content: { text: string }[]
    }

    return {
      failed: answer.isError === true,
      text: answer.content[0]!.text,
      last:
        answer.isError && answer.content.length === 1
          ? null
          : JSON.parse(answer.content.at(-1)!.text),
    }
  }

  return {
    lead,
    module,
    check: (items: unknown[], more = {}) => call('check_automation_items', { items, ...more }),
    open: (item: unknown, more = {}) =>
      call('create_thread', { title: 'Pedido', prompt: 'Trate o pedido', item, ...more }),
    plain: () => call('create_thread', { title: 'Outro', prompt: 'Outro' }),
  }
}

const orders = (count: number, version = 'v1') =>
  Array.from({ length: count }, (_, index) => ({ key: `order:${String(index)}`, version }))

describe.skipIf(!process.env.TEST_MONGODB_URI)('one job per item', () => {
  beforeAll(async () => {
    await connectDb()
    await setupTriggerItemIndexes()
    await agentConversations().insertOne({ ...conversation })
    for (const id of [_id, other])
      await agentTriggers().insertOne({
        _id: id,
        teamId,
        userId,
        name: 'Pedidos',
        triggerType: 'cron',
        targetSessionId: sessionId,
        messageTemplate: 'Trate os pedidos',
        enabled: true,
        itemJobs: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never)
  })

  beforeEach(async () => {
    opened.length = 0
    refuse = undefined
    await triggerItems().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId, sessionId: { $ne: sessionId } })
  })

  afterAll(async () => {
    await triggerItems().deleteMany({ teamId })
    await agentTriggers().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  test('five orders, then the same five with one changed: five jobs, then one', async () => {
    const first = await run()

    expect((await first.check(orders(5))).last).toMatchObject({ alreadyHandled: 0 })
    for (const item of orders(5)) expect((await first.open(item)).failed).toBe(false)
    const changed = [...orders(4), { key: 'order:4', version: 'v2' }]
    const second = await run()
    const answer = (await second.check(changed)).last

    expect(answer.open.map(({ key }: { key: string }) => key)).toEqual(['order:4'])
    expect((await second.open(changed[4])).last).toMatchObject({
      handled: 'redone',
      soFar: { new: 0, redone: 1, already: 4 },
    })
    expect(opened).toHaveLength(6)
    expect(new Set(opened.map(({ requestId }) => requestId)).size).toBe(6)
    expect(await listItems(itemScope)).toMatchObject({
      total: 5,
      lastRun: { new: 0, redone: 1, already: 4, failed: 0, left: 0 },
    })
  })

  test('calls at once for one item open one job', async () => {
    const [a, b] = [await run(), orders(1)[0]]

    await Promise.all([a.open(b), a.open(b), a.open(b)])
    expect(opened).toHaveLength(1)
  })

  test('an opened item has no completion until its job reports done', async () => {
    const first = await run()

    await first.open(orders(1)[0])
    const {
      items: [opened],
    } = await listItems(itemScope)

    if (!opened?.job) throw new Error('The run did not open a job')
    expect(opened.status).toBe('handled')
    expect(opened.jobPhase).toBeUndefined()
    await agentConversations().updateOne(
      { sessionId: opened.job.sessionId, teamId },
      {
        $set: {
          taskReport: { id: 'report', status: 'done', summary: 'Order checked.', at: new Date() },
        },
      },
    )
    expect((await listItems(itemScope)).items[0]?.jobPhase).toBe('completed')
  })

  test('the same key in another automation is another item', async () => {
    const one = await run()
    const two = await run([fire(other, randomUUID())])

    await two.open(orders(1)[0])
    expect(one).toBeDefined()
    const again = await run()

    await again.open(orders(1)[0])
    expect(opened).toHaveLength(2)
  })

  test('two automations in one turn must be told apart', async () => {
    const both = await run([fire(_id, 'a'), fire(other, 'b')])

    expect(both.lead).toContain(other.toHexString())
    expect((await both.open(orders(1)[0])).failed).toBe(true)
    expect((await both.open(orders(1)[0], { automation: triggerId })).failed).toBe(false)
  })

  test('the 21st item waits for the next run, even when all are opened at once', async () => {
    const items = orders(MAX_JOBS_PER_RUN + 3)
    const first = await run()
    const answer = (await first.check(items)).last

    expect(answer.open).toHaveLength(MAX_JOBS_PER_RUN)
    expect(answer.leftForNextRun).toBe(3)
    await Promise.all(items.map((item) => first.open(item)))
    expect(opened).toHaveLength(MAX_JOBS_PER_RUN)
    expect((await listItems(itemScope)).lastRun).toMatchObject({ new: MAX_JOBS_PER_RUN, left: 3 })
    const next = (await (await run()).check(items)).last

    expect(next.open).toHaveLength(3)
    expect(next.alreadyHandled).toBe(MAX_JOBS_PER_RUN)
  })

  test('a fire delivered again keeps the places it already used', async () => {
    const again = fire(_id, 'same-fire')
    const items = orders(MAX_JOBS_PER_RUN + 1)
    const first = await run([again])

    for (const item of items.slice(0, MAX_JOBS_PER_RUN)) await first.open(item)
    expect(JSON.parse((await (await run([again])).open(items.at(-1))).text).status).toBe(
      'left_for_next_run',
    )
  })

  test('a job that could not be opened is not handled and uses no try', async () => {
    refuse = 'The agent is offline'
    const first = await run()

    for (let i = 0; i < 5; i++) expect((await first.open(orders(1)[0])).text).toContain('offline')
    expect(await listItems(itemScope)).toMatchObject({
      lastRun: { new: 0, failed: 1 },
      items: [{ status: 'waiting' }],
    })
    refuse = undefined
    expect((await (await run()).open(orders(1)[0])).last).toMatchObject({ handled: 'new' })
  })

  test('a job that never started is tried again, up to three jobs', async () => {
    for (let i = 0; i < 5; i++) {
      await (await run()).open(orders(1)[0])
      const { jobId } = (await triggerItems().findOne({ triggerId }))!

      await noteItemJobFailed(jobId!, ['a-later-message'])
      expect((await listItems(itemScope)).items[0]!.status).toBe(i < 3 ? 'handled' : 'failed')
      await noteItemJobFailed(jobId!, [`delegation-${jobId!}`])
    }
    expect(opened).toHaveLength(3)
    expect((await (await run()).check(orders(1))).last.waitingForOwner).toEqual(['order:0'])
  })

  test('a server that stopped before the job existed does not lose the item', async () => {
    await (await run()).open(orders(1)[0])
    await triggerItems().updateOne(
      { triggerId },
      {
        $set: { state: 'opening', leaseUntil: new Date(Date.now() + OPENING_LEASE_MS) },
        $unset: { handledAt: '' },
      },
    )
    await (await run()).open(orders(1)[0])
    expect(opened).toHaveLength(1)
    await triggerItems().updateOne({ triggerId }, { $set: { leaseUntil: new Date(0) } })
    expect((await (await run()).open(orders(1)[0])).last).toMatchObject({ handled: 'new' })
    expect(opened).toHaveLength(2)
  })

  test('"Handle again" opens one more job, and can be taken back', async () => {
    await (await run()).open(orders(1)[0])
    const id = itemId(triggerId, 'order:0')

    await askAgain(itemScope, id, true)
    await askAgain(itemScope, id, false)
    await (await run()).open(orders(1)[0])
    expect(opened).toHaveLength(1)
    await askAgain(itemScope, id, true)
    expect((await listItems(itemScope)).items[0]!.status).toBe('again')
    await (await run()).open(orders(1)[0])
    await (await run()).open(orders(1)[0])
    expect(opened).toHaveLength(2)
    await expect(
      askAgain({ ...itemScope, triggerId: other.toHexString() }, id, true),
    ).rejects.toMatchObject({
      code: 'item_not_handled',
    })
  })

  test('outside such a run items are refused, and create_thread works as always', async () => {
    const chat = await run([fire(_id, 'x')], 'user')

    expect(chat.lead).toBeUndefined()
    expect((await chat.open(orders(1)[0])).failed).toBe(true)
    expect((await chat.check(orders(1))).failed).toBe(true)
    expect((await chat.plain()).failed).toBe(false)
    expect(opened).toEqual([{ title: 'Outro', prompt: 'Outro' }])
    await agentTriggers().updateMany({ teamId }, { $unset: { itemJobs: '' } })
    expect((await run()).module).toBe(jobs)
    await agentTriggers().updateMany({ teamId }, { $set: { itemJobs: true } })
  })

  test('a turn that ended leaves no run behind', async () => {
    const turnKey = randomUUID()

    await agentConversations().updateOne(
      { sessionId },
      { $set: { claudeCodePreviewContext: { activeTurnKey: turnKey } } },
    )
    const turn = { sessionId, teamId, turnKey }

    await withItemJobs(undefined, turn, 'trigger', [fire(_id, randomUUID())])
    expect(await activeItemRuns(turn)).toHaveLength(1)
    await clearConversationPreviewTurn(sessionId, teamId, turnKey)
    const after = await agentConversations().findOne({ sessionId })

    expect(after?.claudeCodePreviewContext?.itemRuns).toBeUndefined()
  })

  test('the items go with their automation', async () => {
    await (await run()).open(orders(1)[0])
    await eraseTriggerItemsOf(other.toHexString())
    expect(await triggerItems().countDocuments({ triggerId })).toBe(1)
    await eraseTriggerItemsOf(triggerId)
    expect(await triggerItems().countDocuments({ triggerId })).toBe(0)
  })
})
