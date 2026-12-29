// MEP-2320. Reserve the real item, create through the real tool, and check the saved revision.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { hasPendingUserMessages } from '@/lib/agent/pending-messages'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { getTriggerUsage } from '@/lib/agent/trigger-usage'
import { endJob } from '@/lib/agent/trigger-scheduler'
import { fireTrigger } from '@/lib/agent/trigger-executor'
import { agentRuns } from '@/lib/agent/run-admission'
import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import { botOf } from '@/mexerica/projects/deliverables/tool-bot'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { runWithHiddenSessions } from '@/lib/identity/token-team-scope'
import { projectDeliverablesToolModule } from '@/mexerica/projects/deliverables/tool'
import { deliverables, mongoDeliverableStore } from '@/mexerica/projects/deliverables/store'
import { createDeliverable, updateDeliverable } from '@/mexerica/projects/deliverables/service'
import { deliverableVersions } from '@/mexerica/projects/deliverables/history'
import { mongoProjectStore, projects } from '@/mexerica/projects/store'
import { taskReports } from '@/lib/agent/task-reports'

import { quotePrompt } from './quote-attempt'
import { noteQuoteEnd } from './quote-origin'
import { assertQuoteTarget, quoteCapability } from './quote-target'
import { askAgain, itemQuote, listItems } from './routes'
import {
  claimItem,
  planItems,
  markSeen,
  noteItemJobFailed,
  settleOpened,
  triggerItems,
  undoClaim,
} from './store'

import type { TriggerItem } from './item'
import type { ItemRun } from './run'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const _teamId = new ObjectId()
const _userId = new ObjectId()
const teamId = _teamId.toHexString()
const userId = _userId.toHexString()
const sessionId = randomUUID()
const projectId = randomUUID()
const now = new Date()
const role = 'EDITOR' as const
const actor = { teamId, userId, sessionId, locale: 'pt-BR' }
const reader = { teamId, userId, role }
const scope = { ...actor, triggerId: randomUUID() }
const run: ItemRun = {
  triggerId: scope.triggerId,
  runId: randomUUID(),
  name: 'Pedidos',
  at: now,
  opened: 0,
  requireQuote: true,
}
const deps = { projects: mongoProjectStore, store: mongoDeliverableStore, now: () => new Date() }
const quoteDraft = {
  action: 'create',
  purpose: 'quote',
  kind: 'file',
  title: 'Orçamento fictício',
  content: '10 cadernos',
}
const room = {
  teamId,
  userId,
  generalAccess: 'none' as const,
  title: 'Loja',
  messageCount: 0,
  firstMessage: '',
  createdAt: now,
  lastActiveAt: now,
}

async function reserve(key: string, before: TriggerItem | null = null) {
  const claim = await claimItem(run, actor, { key }, before, {
    do: 'open',
    as: before ? 'redone' : 'new',
    tries: 0,
  })

  if (!claim?.row.quote?.project) throw new Error('Expected an eligible project reservation')

  return claim
}

async function job(order: number, before: TriggerItem | null = null) {
  const claim = await reserve(`pedido:${order}`, before)
  const child = claim.row.jobId!
  const turnKey = randomUUID()
  const ctx: PreviewToolContext = {
    ...actor,
    sessionId: child,
    turnKey,
    callerTurnKey: turnKey,
    turnHuman: false,
  }

  await agentConversations().insertOne({
    ...room,
    title: `Pedido ${order}`,
    sessionId: child,
    parentSessionId: sessionId,
    mexericaProjectId: projectId,
    projectBotId: sessionId,
    delegation: { requestId: claim.requestId, ready: true, promptHash: 'test' },
    metadata: { source: 'agent.thread' },
    claudeCodePreviewContext: { activeTurnKey: turnKey, activeTurnOrigin: 'user' },
  } as never)
  agentRuns.set(child, {
    key: child,
    streamId: child,
    userId,
    sessionId: child,
    done: false,
    createdAt: Date.now(),
    channelIds: [],
  } as never)
  await settleOpened(claim.row)
  const handler = (await projectDeliverablesToolModule(ctx)).handlers(ctx).project_deliverables

  if (!handler) throw new Error('Expected the reserved job quote tool')

  return {
    claim,
    ctx,
    child,
    save: (patch: Record<string, unknown> = {}) =>
      handler({ ...quoteDraft, title: `Orçamento ${order}`, ...patch }),
    finish: async (
      ended: 'completed' | 'uncertain' = 'completed',
      message = `delegation-${child}`,
    ) => {
      await noteQuoteEnd({ targetSessionId: child, userId, teamId }, [message], ended)
      if (message === `delegation-${child}`) {
        agentRuns.delete(child)
        await agentConversations().updateOne(
          { sessionId: child },
          { $unset: { claudeCodePreviewContext: '' } },
        )
      }
    },
  }
}

const states = async () => new Map((await listItems(scope)).items.map((item) => [item.key, item]))
const find = (key: string) => triggerItems().findOne({ triggerId: scope.triggerId, key })

describe.skipIf(!process.env.TEST_MONGODB_URI)('MEP-2320 quote per order', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    await teams().insertOne({
      _id: _teamId,
      name: 'Loja fictícia',
      ownerID: _userId,
      avatarUrl: '',
      contactEmails: [],
      members: [{ userId: _userId, role, joinedAt: now }],
      createdAt: now,
      updatedAt: now,
    })
    await mongoProjectStore.insert({
      _id: projectId,
      teamId,
      name: 'Loja',
      folder: `loja-${projectId}`,
      repos: [],
      instructions: '',
      visibility: 'private',
      memberIds: [],
      createdBy: userId,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    await agentConversations().insertOne({
      ...room,
      sessionId,
      avatar: '05-rembrandt',
      projectBotOf: projectId,
      mexericaProjectId: projectId,
    })
  })

  afterAll(async () => {
    await users().deleteOne({ _id: _userId })
    await agentTriggers().deleteMany({ userId })
    await teams().deleteOne({ _id: _teamId })
    await projects().deleteMany({ teamId })
    await deliverables().deleteMany({ teamId })
    await deliverableVersions().deleteMany({ teamId })
    await triggerItems().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await taskReports().deleteMany({ teamId })
    await closeDb()
  })

  test('eligibility belongs to the owner, the project and the saved one-job option', async () => {
    const destination = { teamId, userId, targetSessionId: sessionId }

    const person = { userId, teamId }

    expect(await quoteCapability(destination, person)).toEqual({ quoteEditable: true })
    await assertQuoteTarget(destination, person, true)
    await expect(assertQuoteTarget(destination, person, false)).rejects.toMatchObject({
      code: 'invalid_item_quote',
    })
    await expect(
      assertQuoteTarget(destination, { ...actor, agentCaller: true }, true),
    ).rejects.toMatchObject({ code: 'item_needs_owner' })
    expect(await quoteCapability({ ...destination, teamId: randomUUID() }, actor)).toEqual({})
  })

  test('eight completed jobs: only five exact saved versions open', async () => {
    await createDeliverable(deps, reader, projectId, {
      kind: 'file',
      title: 'Orçamento 482',
      content: 'Orçamento anterior',
      status: 'todo',
      folder: '',
    })
    const jobs = new Map<number, Awaited<ReturnType<typeof job>>>()

    for (const order of [478, 479, 480, 481, 482, 483, 484, 485]) jobs.set(order, await job(order))

    const first = jobs.get(478)!

    expect(quotePrompt(first.claim.row, 'Trate o pedido')).toContain('purpose "quote"')
    expect(await memoryAudience(first.ctx, { internalDelegation: true })).toBe('private')
    expect(await botOf(first.child)).toBe(sessionId)
    expect((await first.save()).isError).toBeUndefined()
    expect((await states()).get('pedido:478')?.quote).toEqual({ status: 'pending' })
    await first.finish('completed', 'not-the-delegation')
    expect((await states()).get('pedido:478')?.quote).toEqual({ status: 'pending' })
    for (const order of [479, 480, 481, 483, 485])
      expect((await jobs.get(order)!.save()).isError).toBeUndefined()

    const from483 = (await find('pedido:483'))!.quote!.version!

    expect((await jobs.get(484)!.save({ id: from483.deliverableId })).isError).toBe(true)
    expect((await jobs.get(484)!.save({ projectId: randomUUID() })).isError).toBe(true)
    await updateDeliverable(deps, reader, projectId, from483.deliverableId, {
      expectedRevision: 1,
      content: 'Revisão atual diferente',
    })
    await agentConversations().updateOne(
      { sessionId: jobs.get(482)!.child },
      {
        $set: {
          taskReport: {
            id: 'reported-alone',
            status: 'done',
            summary: 'documento gerado',
            at: new Date(),
          },
        },
      },
    )
    const from485 = (await find('pedido:485'))!.quote!.version!

    await deliverableVersions().updateOne(
      { _id: from485.versionId },
      { $set: { teamId: 'outra-equipe', title: 'Privado', content: 'Segredo' } },
    )
    for (const each of jobs.values()) await each.finish()
    await first.finish('uncertain') // a delayed failure cannot undo the confirmed completion
    const byOrder = await states()

    for (const order of [478, 479, 480, 481, 483]) {
      const item = byOrder.get(`pedido:${order}`)!

      expect(item).toMatchObject({
        status: 'handled',
        jobPhase: 'completed',
        quote: { status: 'delivered' },
      })
      if (item.quote?.status !== 'delivered') throw new Error('Expected delivery')
      expect(await itemQuote(scope, item.id, item.quote.versionId)).toEqual({
        revision: 1,
        content: '10 cadernos',
        title: `Orçamento ${order}`,
      })
    }
    for (const order of [482, 484])
      expect(byOrder.get(`pedido:${order}`)).toMatchObject({
        status: 'handled',
        jobPhase: 'completed',
        quote: { status: 'missing' },
      })
    const inaccessible = byOrder.get('pedido:485')!

    expect(inaccessible.quote).toEqual({ status: 'unconfirmed' })
    expect(JSON.stringify(inaccessible)).not.toMatch(/Privado|Segredo/u)
    await expect(itemQuote(scope, inaccessible.id, from485.versionId)).rejects.toMatchObject({
      code: 'item_quote_unavailable',
    })
    console.log(
      '478–481 e 483: entregues, revisão 1; 482/484: faltou entregar; 485: sem confirmação.',
    )
  })

  test('a new delegated turn cannot use a quote reservation after the original turn ended', async () => {
    const work = await job(492)

    expect((await work.save()).isError).toBeUndefined()
    await work.finish()
    const row = (await find('pedido:492'))!
    const version = row.quote!.version!
    const turnKey = randomUUID()
    const ctx = { ...work.ctx, turnKey, callerTurnKey: turnKey }

    await agentConversations().updateOne(
      { sessionId: work.child },
      {
        $set: { claudeCodePreviewContext: { activeTurnKey: turnKey, activeTurnOrigin: 'user' } },
      },
    )
    agentRuns.set(work.child, {
      key: work.child,
      streamId: work.child,
      userId,
      sessionId: work.child,
      done: false,
      createdAt: Date.now(),
      channelIds: [],
    } as never)

    expect(
      (await projectDeliverablesToolModule(ctx)).handlers(ctx).project_deliverables,
    ).toBeUndefined()
    expect((await work.save()).isError).toBe(true)
    expect(await deliverables().countDocuments({ teamId, 'source.sessionId': work.child })).toBe(1)
    await work.finish()
    expect((await find(row.key))?.quote?.ambiguous).toBeUndefined()
    expect(await itemQuote(scope, row._id, version.versionId)).toMatchObject({ revision: 1 })
  })

  test('the exact version is checked again on access changes, retirement and hidden work', async () => {
    const work = await job(486)

    expect((await work.save()).isError).toBeUndefined()
    await work.finish()
    const row = (await find('pedido:486'))!
    const { versionId, deliverableId } = row.quote!.version!

    expect((await states()).get('pedido:486')?.quote).toEqual({ status: 'delivered', versionId })
    await projects().updateOne(
      { _id: projectId },
      { $set: { visibility: 'private', createdBy: randomUUID() } },
    )
    await expect(itemQuote(scope, row._id, versionId)).rejects.toMatchObject({
      code: 'item_quote_unavailable',
    })
    expect((await states()).get('pedido:486')?.quote).toEqual({ status: 'unconfirmed' })
    await projects().updateOne(
      { _id: projectId },
      { $set: { createdBy: userId, visibility: 'private' } },
    )
    const hidden = await runWithHiddenSessions(new Set([work.child]), states)

    expect(hidden.get('pedido:486')?.job).toBeUndefined()
    expect(hidden.get('pedido:486')?.quote).toEqual({ status: 'unconfirmed' })
    await expect(
      itemQuote({ ...scope, teamId: randomUUID() }, row._id, versionId),
    ).rejects.toMatchObject({ code: 'item_quote_unavailable' })
    await mongoDeliverableStore.trash(teamId, projectId, deliverableId, 1, userId, new Date())
    expect((await states()).get('pedido:486')?.quote).toEqual({ status: 'unconfirmed' })
    await mongoDeliverableStore.restore(teamId, projectId, deliverableId)
    expect((await states()).get('pedido:486')?.quote?.status).toBe('delivered')
    await deliverableVersions().deleteOne({ _id: versionId })
    expect((await states()).get('pedido:486')?.quote).toEqual({ status: 'unconfirmed' })
    await expect(itemQuote(scope, row._id, versionId)).rejects.toMatchObject({
      code: 'item_quote_unavailable',
    })
  })

  test('a second candidate is uncertain and a late old attempt cannot bind after a redo', async () => {
    const work = await job(487)

    expect((await work.save()).isError).toBeUndefined()
    expect((await work.save({ title: 'Segunda proposta' })).isError).toBe(true)
    expect(await deliverables().countDocuments({ teamId, 'source.sessionId': work.child })).toBe(1)
    await work.finish()
    const old = (await find('pedido:487'))!

    expect((await states()).get(old.key)?.quote).toEqual({ status: 'unconfirmed' })
    await askAgain(scope, old._id, true)
    const redo = await job(487, (await find(old.key))!)

    expect((await work.save()).isError).toBe(true)
    const current = (await find(old.key))!

    expect(current.quote?.version).toBeUndefined()
    expect(current.quote?.jobId).toBe(redo.child)
    expect(current.handledAt).toBeDefined()
    expect((await redo.save()).isError).toBeUndefined()
    await redo.finish()
    const linked = (await find(old.key))!
    const later = await reserve(old.key, linked)

    await undoClaim(later)
    await markSeen({ ...run, runId: 'duplicated-event' }, actor, [{ key: old.key }], 'already')
    expect((await find(old.key))?.quote).toEqual(linked.quote)
    expect((await planItems(scope.triggerId, [{ key: old.key }]))[0]?.plan).toEqual({ do: 'skip' })
    await expect(itemQuote(scope, old._id, old.quote!.version!.versionId)).rejects.toMatchObject({
      code: 'item_quote_unavailable',
    })
    expect(await itemQuote(scope, old._id, linked.quote!.version!.versionId)).toMatchObject({
      revision: 1,
    })
  })

  test('paused, retained, and never started jobs do not produce false missing states', async () => {
    const work = await job(488)

    await work.finish()
    const row = (await find('pedido:488'))!
    const report = {
      id: 'retained-report',
      status: 'done' as const,
      summary: 'Retido',
      at: new Date(),
    }

    await agentConversations().updateOne(
      { sessionId: work.child },
      { $set: { taskReport: report } },
    )
    await taskReports().insertOne({
      _id: report.id,
      teamId,
      userId,
      sessionId: work.child,
      parentSessionId: sessionId,
      reportId: report.id,
      status: report.status,
      summary: report.summary,
      createdAt: report.at,
      droppedAt: report.at,
    })
    expect((await states()).get(row.key)?.quote).toEqual({ status: 'unconfirmed' })
    await agentConversations().updateOne(
      { sessionId: work.child },
      { $set: { 'taskReport.status': 'ready' } },
    )
    expect((await states()).get(row.key)?.quote).toEqual({ status: 'unconfirmed' })
    const unopened = await reserve('pedido:489')

    await undoClaim(unopened)
    expect((await states()).get('pedido:489')).toMatchObject({ status: 'waiting' })
    expect((await states()).get('pedido:489')?.quote).toBeUndefined()
  })

  test('a job that stopped after leaving a trace asks for confirmation instead of waiting', async () => {
    const work = await job(493)

    agentRuns.delete(work.child)
    await agentConversations().updateOne(
      { sessionId: work.child },
      {
        $set: {
          claudeCodePreview: { sessionId: 'trace-of-work' } as never,
          taskReport: { id: 'prior', status: 'waiting', summary: 'Aguardava', at: new Date() },
        },
        $unset: { claudeCodePreviewContext: '' },
      },
    )
    expect((await states()).get('pedido:493')).toMatchObject({
      status: 'handled',
      quote: { status: 'pending' },
    })
    await noteItemJobFailed(work.child, [`delegation-${work.child}`])
    expect((await states()).get('pedido:493')).toMatchObject({
      status: 'failed',
      quote: { status: 'unconfirmed' },
    })
  })

  test('a project document read failure leaves the items and only withholds confirmation', async () => {
    const work = await job(490)

    expect((await work.save()).isError).toBeUndefined()
    await work.finish()
    const findRows = Reflect.get(Collection.prototype, 'find') as typeof Collection.prototype.find

    Collection.prototype.find = function (this: Collection, ...args: Parameters<typeof findRows>) {
      if (this.collectionName === 'mexerica_deliverable_versions')
        throw new Error('Transient read failure')

      return Reflect.apply(findRows, this, args)
    } as typeof findRows
    try {
      expect((await states()).get('pedido:490')).toMatchObject({
        status: 'handled',
        quote: { status: 'unconfirmed' },
      })
    } finally {
      Collection.prototype.find = findRows
    }
    expect((await states()).get('pedido:490')?.quote?.status).toBe('delivered')
  })

  test('purged quotes cannot be opened and the item itself expires on its existing floor', async () => {
    const work = await job(491)

    expect((await work.save()).isError).toBeUndefined()
    await work.finish()
    const row = (await find('pedido:491'))!
    const { versionId, deliverableId } = row.quote!.version!

    await mongoDeliverableStore.trash(teamId, projectId, deliverableId, 1, userId, new Date())
    await mongoDeliverableStore.purge(teamId, projectId, deliverableId)
    expect((await states()).get(row.key)?.quote).toEqual({ status: 'unconfirmed' })
    await triggerItems().updateOne({ _id: row._id }, { $set: { deleteAt: new Date(0) } })
    expect((await states()).has(row.key)).toBe(false)
    await expect(itemQuote(scope, row._id, versionId)).rejects.toMatchObject({
      code: 'item_quote_unavailable',
    })
  })

  test('a blocked account exits actual dispatch without touching the item list, queue, or work history', async () => {
    const id = new ObjectId()
    const blocked = {
      _id: id,
      userId,
      teamId,
      targetSessionId: sessionId,
      name: 'Pedidos',
      triggerType: 'cron' as const,
      enabled: true,
      itemJobs: true,
      requireQuote: true,
      messageTemplate: 'Confira os pedidos',
      createdAt: now,
      updatedAt: now,
      executionAuthorizationStatus: 'valid' as const,
    }

    await agentTriggers().insertOne(blocked)
    await users().insertOne({ _id: _userId, mexericaBlockedAt: now } as never)
    await expect(
      fireTrigger(blocked, undefined, { runKind: 'scheduled', fireId: 'blocked-order' }),
    ).rejects.toMatchObject({ code: 'account_disabled' })
    expect((await agentTriggers().findOne({ _id: id }))?.enabled).toBe(true)
    expect((await agentTriggers().findOne({ _id: id }))?.failedRunCount).toBeUndefined()
    await users().deleteOne({ _id: _userId })
    expect((await getTriggerUsage(id.toHexString(), teamId)).totals.turns).toBe(0)
    expect(await agentMessages().countDocuments({ sessionId })).toBe(0)
    expect(await hasPendingUserMessages(userId, sessionId)).toBe(false)
    expect(await listItems({ ...scope, triggerId: id.toHexString() })).toEqual({
      total: 0,
      items: [],
    })
  })
})
