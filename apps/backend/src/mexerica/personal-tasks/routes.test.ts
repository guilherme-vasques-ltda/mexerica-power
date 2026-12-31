import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { teamsRoutes } from '@/routes/teams'

import { createPersonalTasksRoutes } from './routes'
import { createPersonalTasksService } from './store'

import type { Snapshot } from './model'
import type { PersonalTasksRepository } from './store'
import type { TeamAuthVariables } from '@/middleware/auth'

const now = Date.parse('2026-12-16T16:00:00Z')
const first = '111111111111111111111111'
const second = '222222222222222222222222'
const team = '333333333333333333333333'
const path = '/personal-tasks/v1'
const listId = 'd52261eb-aa42-4ceb-8fbb-5955c2e727df'
const itemId = '58510431-106f-42d6-82f3-e21a93e12cf3'
const fields = { title: 'Orçamento fictício', listId: 'inbox', priority: 'high', due: null }
const op = (at = now) => `${String(at)}-${crypto.randomUUID()}`

function harness(ownsNote?: () => Promise<boolean>) {
  const records = new Map<
    string,
    NonNullable<Awaited<ReturnType<PersonalTasksRepository['read']>>>
  >()
  const repository: PersonalTasksRepository = {
    async read(key) {
      return records.get(key) ?? null
    },
    async commit(_owner, key, previousRev, next) {
      if (records.get(key)?.revision !== previousRev) return false
      records.set(key, next)

      return true
    },
  }
  let allowed = true
  let blocks = true
  let completionNotices = false
  let notes = true
  const service = () => createPersonalTasksService(repository, 'test-fingerprint-key', () => now)
  const app = () => {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      const actor = c.req.header('actor') ?? first

      c.set('userId', actor)
      const workspace = c.req.header('workspace') ?? team

      c.set('teamId', workspace)
      c.set('team', { id: workspace, name: 'Sample team' } as TeamAuthVariables['team'])
      c.set('teamRole', actor === second ? 'ADMINISTRATOR' : 'VIEWER')
      if (!c.req.header('sessionless')) c.set('sessionId', 'signed-in-session')
      if (c.req.header('limited')) c.set('agentRun', true)
      await next()
    })
    app.route(
      path,
      createPersonalTasksRoutes({
        enabled: () => allowed,
        blocks: () => blocks,
        completionNotices: () => completionNotices,
        notesEnabled: () => notes,
        ownsNote,
        server: 'test',
        service: service(),
      }),
    )

    return (url: string, body?: object, headers?: Record<string, string>) =>
      app.request(`${path}${url}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Mexerica-Expected-User': first,
          ...headers,
        },
        body: body && JSON.stringify(body),
      })
  }

  return {
    request: app(),
    reconnect: app,
    disable: () => {
      allowed = false
    },
    blocksOff: () => {
      blocks = false
    },
    notesOff: () => {
      notes = false
    },
    setCompletionNotices: (on: boolean) => {
      completionNotices = on
    },
    records,
  }
}

const create = (overrides: Record<string, unknown> = {}) => ({
  opId: op(),
  kind: 'item.create',
  id: itemId,
  fields,
  ...overrides,
})

describe('private personal tasks', () => {
  test('disabling Notes hides and blocks meeting links without reading the note', async () => {
    const noteId = crypto.randomUUID()
    let reads = 0
    const h = harness(async () => {
      reads += 1

      return true
    })
    const features = async () =>
      ((await (await h.request('/capability')).json()) as { features: string[] }).features

    expect(await features()).toContain('meetingTasks')
    h.notesOff()
    expect(await features()).not.toContain('meetingTasks')
    expect((await h.request(`/meeting-links/${noteId}`)).status).toBe(404)
    expect(
      (await h.request('/apply', create({ meetingStep: { noteId, stepId: 'a'.repeat(64) } })))
        .status,
    ).toBe(404)
    expect((await h.request('/apply', create())).status).toBe(200)
    expect(reads).toBe(0)
  })

  test('completion notice follows the exact task across retries and stays private', async () => {
    const h = harness()
    const apply = (change: Record<string, unknown>, headers?: Record<string, string>) =>
      h.request('/apply', { opId: op(), id: itemId, ...change }, headers)
    const watch = { kind: 'item.completion_notice', enabled: true, baseRev: 1 }
    const read = async (headers?: Record<string, string>) =>
      (await (await h.reconnect()('/snapshot', undefined, headers)).json()) as Snapshot

    expect((await h.request('/apply', create())).status).toBe(200)
    expect((await apply(watch)).status).toBe(409)
    h.setCompletionNotices(true)
    expect((await apply(watch, { limited: '1' })).status).toBe(404)
    expect((await apply(watch)).status).toBe(200)
    expect((await read()).completionNotices).toEqual([{ taskId: itemId }])

    const opId = op()
    const complete = { kind: 'item.complete', opId, baseRev: 1 }
    const answers = await Promise.all([apply(complete), apply(complete)])

    expect(answers.map(({ status }) => status)).toEqual([200, 200])
    const snapshot = await read()

    expect(snapshot.completionNotices).toEqual([
      { taskId: itemId, completedAt: new Date(now).toISOString() },
    ])
    expect(
      (await read({ actor: second, 'X-Mexerica-Expected-User': second })).completionNotices,
    ).toBeUndefined()
    expect((await read({ workspace: second })).completionNotices).toBeUndefined()
    h.setCompletionNotices(false)
    expect((await read()).completionNotices).toBeUndefined()
    h.setCompletionNotices(true)
    expect(
      (await apply({ ...watch, enabled: false, baseRev: snapshot.items[0]?.rev })).status,
    ).toBe(200)
    expect((await apply(complete)).status).toBe(200)
    expect((await read()).completionNotices).toBeUndefined()
  })
  test('the mounted teams API requires authentication even for the capability', async () => {
    const app = new Hono()

    app.onError(errorHandler)
    app.route('/teams', teamsRoutes)
    expect((await app.request(`/teams/${team}${path}/capability`)).status).toBe(401)
    expect((await app.request(`/teams/${team}${path}/apply`, { method: 'POST' })).status).toBe(401)
  })

  test('time set aside is offered by default; turned off, it is hidden and refused while tasks go on', async () => {
    const h = harness()
    const reserve = () => ({
      opId: op(),
      kind: 'block.create',
      id: crypto.randomUUID(),
      taskId: itemId,
      start: { date: '2026-12-18', time: '10:00', zone: 'America/Sao_Paulo' },
      minutes: 30,
    })
    const read = async (url: string) =>
      (await (await h.request(url)).json()) as { features?: string[]; blocks?: unknown[] }

    expect((await h.request('/apply', create())).status).toBe(200)
    expect((await h.request('/apply', reserve())).status).toBe(200)
    expect((await read('/capability')).features).toContain('blocks')
    expect((await read('/snapshot')).blocks).toHaveLength(1)

    h.blocksOff()
    expect((await read('/capability')).features).toEqual([
      'details',
      'repeat',
      'archive',
      'weekPlan',
    ])
    expect(await read('/snapshot')).not.toHaveProperty('blocks')
    const refused = await h.request('/apply', reserve())

    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ error: { code: 'personal_tasks_blocks_off' } })
    expect((await h.request('/apply', create({ id: crypto.randomUUID() }))).status).toBe(200)
  })

  test('off, non-human, and mismatched accounts cannot reach any data', async () => {
    const h = harness()

    expect((await h.request('/capability')).status).toBe(200)
    const denied: Record<string, string>[] = [
      { sessionless: '1' },
      { limited: '1' },
      { actor: second },
    ]

    for (const headers of denied) {
      expect((await h.request('/snapshot', undefined, headers)).status).toBe(404)
      expect((await h.request('/apply', create(), headers)).status).toBe(404)
    }
    h.disable()
    expect((await h.request('/capability')).status).toBe(404)
    expect((await h.request('/apply', create())).status).toBe(404)
    expect(h.records.size).toBe(0)
  })

  test('isolates other members (including administrators) and teams; unknown writes agree', async () => {
    const { request } = harness()
    const written = await request('/apply', create())

    expect(written.status).toBe(200)
    expect(written.headers.get('cache-control')).toBe('private, no-store')
    const other = { actor: second, 'X-Mexerica-Expected-User': second }
    const response = await request('/snapshot', undefined, other)

    expect(await response.json()).toEqual({ lists: [], items: [], revision: 0 })
    expect(await (await request('/snapshot', undefined, { workspace: second })).json()).toEqual({
      lists: [],
      items: [],
      revision: 0,
    })
    const change = { kind: 'item.complete', baseRev: 1, opId: op() }
    const known = await request('/apply', { ...change, id: itemId }, other)
    const unknown = await request('/apply', { ...change, id: listId }, other)

    expect(known.status).toBe(404)
    expect(await known.json()).toEqual(await unknown.json())
  })

  test('atomically repeats receipts after a lost response, rejects changed op IDs and stale revisions', async () => {
    const h = harness()
    const command = create()
    const [left, right] = await Promise.all([
      h.request('/apply', command),
      h.request('/apply', command),
    ])

    expect(left.status).toBe(200)
    const original = await left.json()

    expect(await right.json()).toEqual(original)
    expect(await (await h.reconnect()('/apply', command)).json()).toEqual(original)
    expect(
      (await h.request('/apply', { ...command, fields: { ...fields, title: 'Outro' } })).status,
    ).toBe(409)
    const complete = (baseRev: number) => ({
      opId: op(),
      id: itemId,
      baseRev,
      kind: 'item.complete',
    })

    expect((await h.request('/apply', complete(1))).status).toBe(200)
    expect((await h.request('/apply', complete(1))).status).toBe(409)
    const reopened = await h.request('/apply', { ...complete(2), kind: 'item.reopen' })

    expect(reopened.status).toBe(200)
    const snapshot = await (await h.request('/snapshot')).json()

    expect(snapshot).toMatchObject({ items: [{ id: itemId, rev: 3, completedAt: null }] })
    expect((await h.request('/apply', { ...complete(3), kind: 'item.delete' })).status).toBe(200)
    expect(await (await h.request('/snapshot')).json()).toEqual({
      revision: 4,
      lists: [],
      items: [],
    })
    expect((await h.request('/apply', create({ opId: op(now - 90_000_000) }))).status).toBe(409)
  })

  test('a write answers with only the revision unless the list was asked for', async () => {
    const answer = await harness().request('/apply', create())

    expect(await answer.json()).toEqual({ revision: 1 })
  })

  test('each write that asks for the list gets the same one the next read gives', async () => {
    const h = harness()
    const daily = crypto.randomUUID()
    const due = { date: '2026-12-16', time: '09:00', zone: 'America/Sao_Paulo' }
    const start = { ...due, time: '10:00' }
    const write = async (command: object) => {
      const answer = await h.request(
        '/apply',
        { opId: op(), ...command },
        { Prefer: 'return=representation' },
      )
      const { revision, snapshot } = (await answer.json()) as {
        revision: number
        snapshot: Snapshot
      }

      expect(answer.status).toBe(200)
      expect(snapshot).toEqual((await (await h.request('/snapshot')).json()) as Snapshot)
      expect(snapshot).not.toHaveProperty('receipts')

      return { revision, snapshot }
    }
    const created = { opId: op(), kind: 'list.create', id: listId, name: 'Casa' }
    const repeating = { ...fields, listId, due, repeat: { every: 'day', interval: 1 } }

    expect((await write(created)).revision).toBe(1)
    await write({ kind: 'item.create', id: itemId, fields: { ...fields, listId } })
    await write({ kind: 'item.create', id: daily, fields: repeating })
    for (const taskId of [itemId, daily])
      await write({ kind: 'block.create', id: crypto.randomUUID(), taskId, start, minutes: 30 })
    const ticked = await write({ kind: 'item.complete', id: daily, baseRev: 3 })

    expect(ticked.snapshot.items).toHaveLength(3)
    expect(ticked.snapshot.blocks?.map(({ status }) => status)).toEqual(['open', 'done'])
    // A replay keeps its own revision and brings the list as it is now.
    expect(await write(created)).toEqual({ revision: 1, snapshot: ticked.snapshot })
    await write({ kind: 'list.delete', id: listId, baseRev: 1, moveToInbox: true })
    h.blocksOff()
    const hidden = await write({ kind: 'item.create', id: crypto.randomUUID(), fields })

    expect(hidden.snapshot).not.toHaveProperty('blocks')
    expect((await write(created)).snapshot).not.toHaveProperty('blocks')
  })

  test('moves a nonempty list to Inbox only when requested, keeping every item', async () => {
    const { request } = harness()

    expect(
      (await request('/apply', { opId: op(), kind: 'list.create', id: listId, name: 'Casa' }))
        .status,
    ).toBe(200)
    expect((await request('/apply', create({ fields: { ...fields, listId } }))).status).toBe(200)
    const remove = { opId: op(), kind: 'list.delete', id: listId, baseRev: 1, moveToInbox: false }

    expect((await request('/apply', remove)).status).toBe(409)
    expect((await request('/apply', { ...remove, moveToInbox: true })).status).toBe(200)
    expect(await (await request('/snapshot')).json()).toMatchObject({
      lists: [],
      items: [{ id: itemId, listId: 'inbox', rev: 3 }],
    })
    expect((await request('/apply', { ...remove, id: 'inbox' })).status).toBe(400)
  })

  test('accepts civil days without instants and validates local clock and strict ownership fields', async () => {
    const { request } = harness()

    expect((await request('/apply', create({ userId: second }))).status).toBe(400)
    const due = (value: object) => create({ fields: { ...fields, due: value } })

    expect((await request('/apply', due({ date: '2027-02-29' }))).status).toBe(400)
    expect(
      (
        await request(
          '/apply',
          due({ date: '2027-03-14', time: '02:30', zone: 'America/New_York' }),
        )
      ).status,
    ).toBe(400)
    const repeated = { date: '2027-11-07', time: '01:30', zone: 'America/New_York' }

    expect((await request('/apply', due(repeated))).status).toBe(400)
    expect((await request('/apply', due({ ...repeated, offset: '-04:00' }))).status).toBe(200)
    const edit = { ...due({ date: '2027-01-10' }), baseRev: 1, kind: 'item.edit' }

    expect((await request('/apply', edit)).status).toBe(200)
    expect(await (await request('/snapshot')).json()).toMatchObject({
      items: [{ due: { date: '2027-01-10' } }],
    })
  })
})
