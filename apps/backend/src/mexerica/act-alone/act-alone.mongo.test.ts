// What runs without a card against a real MongoDB: when it may, what stays on record, and an undo
// that gives back what was there and never touches what came after.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations } from '@/lib/agent/db/shared'
import { renameConversationTool } from '@/lib/agent/tools-rename'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'

import { BERGA_SOURCE } from '../berga/marker'
import { createBergaRoutes } from '../berga/routes'
import { botAvatar } from '../chat-settings/catalog-bot'
import { markSuspectTurn, suspectTurns } from '../outside-check/suspect-turn'
import { personalAreasToolModule } from '../personal-areas-tools'
import { opId, services } from '../personal-areas-tools/run-shared'
import { createPersonalTasksService, mongoPersonalTasks } from '../personal-tasks/store'

import { changeFaceAlone } from './bot-face'
import { ALONE_KINDS } from './kinds'
import { markOutsideTools, watchOutside } from './outside'
import { actorOf, mayActAlone } from './policy'
import { renameAsks, withRenameUndo } from './rename'
import { aloneActions, asksFirst, saveAloneSettings, setupAloneIndexes } from './store'

import type { AloneKind } from './kinds'
import type { HistoryPage } from '../berga/action-history'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { TeamAuthVariables } from '@/middleware/auth'

const owner = new ObjectId()
const teammate = new ObjectId()
const team = new ObjectId()
const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
const BOT = randomUUID()
const ASKING = randomUUID()
const BERGA = randomUUID()
const TASK = randomUUID()
const yes = () => Promise.resolve(true)
const may = (ctx: PreviewToolContext, kind: AloneKind) => mayActAlone(ctx, kind, yes)

const turn = (sessionId: string, more: Partial<PreviewToolContext> = {}): PreviewToolContext => ({
  ...scope,
  sessionId,
  turnKey: randomUUID(),
  turnOrigin: 'user',
  turnHuman: true,
  actionUndo: true,
  locale: 'pt-BR',
  ...more,
})

async function call(ctx: PreviewToolContext, name: string, args: Record<string, unknown>) {
  const module = await personalAreasToolModule(ctx, {
    turn: yes,
    area: () => true,
    alone: { asks: asksFirst, actor: actorOf, may },
  })
  const result = await module.handlers(ctx)[name]!(args)
  const [content] = result.content as { text: string }[]

  return JSON.parse(content!.text) as Record<string, Record<string, unknown>>
}

async function http(path: string, method = 'GET', body?: unknown, who = scope, extra = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('userId', who.userId)
    c.set('teamId', who.teamId)
    for (const [key, value] of Object.entries(extra)) c.set(key as 'userId', value as string)
    await next()
  })
  app.route('/berga', createBergaRoutes())

  return app.request(`/berga${path}`, {
    method,
    ...(body
      ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
      : {}),
  })
}
const undo = (id: unknown, who = scope) => http(`/actions/${String(id)}/undo`, 'POST', {}, who)
const history = async (query = '') =>
  (await (
    await http(`/history?since=${new Date(Date.now() - 86_400_000).toISOString()}${query}`)
  ).json()) as HistoryPage

const asOwner = { ...scope, server: config.auth.publicBaseUrl }
const noteFields = {
  body: 'Reunião às 9h',
  category: '',
  color: '',
  pinned: false,
  archived: false,
}

async function newNote(title = 'Reunião') {
  const id = randomUUID()

  await services().notes.apply(asOwner, {
    kind: 'note.create',
    id,
    opId: opId(),
    fields: { ...noteFields, title },
  } as never)

  return id
}
const taskFields = {
  title: 'Pagar o aluguel',
  notes: 'Conferir o recibo. '.repeat(90).trim(),
  listId: 'inbox',
  priority: 'high',
  due: { date: '2027-01-31', time: '09:00', zone: 'America/Sao_Paulo' },
  repeat: { every: 'month', interval: 1 },
}
const readTask = async (id: string) =>
  (await services().tasks.snapshot(asOwner)).items.find((item) => item.id === id)

/** A monthly task on the 31st whose February date is the 28th: the undo must not lose the 31. */
async function newTask() {
  const id = randomUUID()
  const command = { id, opId: opId() }

  await services().tasks.apply(asOwner, {
    ...command,
    kind: 'item.create',
    fields: taskFields,
  } as never)
  const { rev } = (await readTask(id))!

  await services().tasks.apply(asOwner, {
    ...command,
    opId: opId(),
    baseRev: rev,
    kind: 'item.complete',
  } as never)
  const task = (await readTask(id))!

  expect(task).toMatchObject({ due: { date: '2027-02-28' }, repeat: { day: 31 } })

  return task
}
const readNote = (id: string) => services().notes.read(asOwner, id)
const conversation = (sessionId: string) => agentConversations().findOne({ sessionId })

async function rename(ctx: PreviewToolContext, input: Record<string, unknown>) {
  const tools = withRenameUndo(
    { rename_conversation: renameConversationTool(ctx.userId, ctx.sessionId, ctx.teamId) },
    ctx,
  )
  const run = tools.rename_conversation.execute as unknown as (
    input: unknown,
    options: unknown,
  ) => Promise<Record<string, Record<string, unknown>>>

  return run(input, {})
}

async function face(ctx: PreviewToolContext, value: string) {
  const current = await botAvatar.resolve(ctx)

  if (typeof current === 'string') throw new Error(current)

  return changeFaceAlone(ctx, current, { value, display: botAvatar.displayOf(value, current) }, may)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('what can be undone needs no card', () => {
  const savedDb = config.mongoDb

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI)
      throw new Error('Use an isolated test database')
    await closeDb()
    Object.assign(config, { mongoDb: `nuphos_test_alone_${team.toHexString()}` })
    await connectDb()
    await setupAloneIndexes()
    const now = new Date()

    await users().insertMany(
      [owner, teammate].map((_id) => ({
        _id,
        email: `${_id.toHexString()}@exemplo.invalid`,
        createdAt: now,
      })) as never,
    )
    await teams().insertOne({
      _id: team,
      name: 'Equipe fictícia',
      ownerID: owner,
      createdAt: now,
      members: [owner, teammate].map((userId) => ({ userId, role: 'MEMBER', joinedAt: now })),
    } as never)
  })
  beforeEach(async () => {
    await agentConversations().deleteMany({ teamId: scope.teamId })
    await aloneActions().deleteMany({})
    await saveAloneSettings(scope, { off: false })
    for (const kind of ALONE_KINDS) await saveAloneSettings(scope, { kind, ask: false })
    await agentConversations().insertMany(
      [
        { sessionId: BOT, title: 'Vendas', avatar: 'base' },
        { sessionId: ASKING, title: 'Pergunta', avatar: 'base' },
        { sessionId: BERGA, title: 'Berga', avatar: 'base', metadata: { source: BERGA_SOURCE } },
        { sessionId: TASK, title: 'Nome antigo' },
      ].map((row) => ({ ...row, ...scope }) as unknown as AgentConversation),
    )
    await setSessionBypass(BOT, scope.userId, true)
    await setSessionBypass(TASK, scope.userId, true)
  })
  afterAll(async () => {
    const { db } = await import('@/lib/db')

    await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  test('a saved note is replaced at once, shows in the history and comes back whole', async () => {
    const id = await newNote()
    const { updated, proposed } = await call(turn(BOT), 'personal_note_update', {
      id,
      title: 'Reunião de vendas',
      body: 'Reunião às 10h',
    })

    expect(proposed).toBeUndefined()
    expect(await readNote(id)).toMatchObject({ title: 'Reunião de vendas', body: 'Reunião às 10h' })
    const [entry] = (await history()).entries
    const acted = updated!.acted as { id: string }

    expect(entry).toMatchObject({
      kind: 'change',
      subject: 'note',
      outcome: 'done',
      approval: 'rule',
      botId: BOT,
      botName: 'Vendas',
      undoId: acted.id,
      changes: [
        { field: 'title', from: 'Reunião', to: 'Reunião de vendas' },
        { field: 'body', from: 'Reunião às 9h', to: 'Reunião às 10h' },
      ],
    })
    expect((await undo(acted.id)).status).toBe(200)
    expect(await readNote(id)).toMatchObject({ title: 'Reunião', body: 'Reunião às 9h' })
    expect(await (await http(`/actions/${acted.id}`)).json()).toEqual({ state: 'undone' })
    const [after] = (await history()).entries

    expect(after).toMatchObject({ outcome: 'undone' })
    expect(after).not.toHaveProperty('undoId')
    expect(await aloneActions().findOne({ _id: acted.id })).not.toHaveProperty('before')
    // The same click twice is the same as once.
    expect((await undo(acted.id)).status).toBe(200)
  })

  test('an undo never erases what the person wrote after', async () => {
    const id = await newNote()
    const { updated } = await call(turn(BOT), 'personal_note_update', { id, title: 'Trocado' })
    const note = await readNote(id)

    await services().notes.apply(asOwner, {
      kind: 'note.edit',
      id,
      baseRev: note.rev,
      opId: opId(),
      fields: { ...noteFields, title: 'Trocado', body: 'Escrito depois' },
    } as never)
    const answer = await undo((updated!.acted as { id: string }).id)

    expect(answer.status).toBe(409)
    expect(await answer.json()).toMatchObject({ error: { code: 'berga_action_changed' } })
    expect(await readNote(id)).toMatchObject({ title: 'Trocado', body: 'Escrito depois' })
  })

  test('an edited task comes back whole, its repeat and hour included', async () => {
    const before = await newTask()
    const { edited } = await call(turn(BOT), 'personal_task_update', {
      id: before.id,
      title: 'Outro',
      notes: 'Curto',
      priority: 'low',
      date: '2027-03-05',
      time: null,
    })
    const { id: action } = edited!.acted as { id: string }
    const [entry] = (await history()).entries

    expect(entry).toMatchObject({ kind: 'change', subject: 'task', botId: BOT, undoId: action })
    expect(await readTask(before.id)).toMatchObject({ title: 'Outro', repeat: { day: 5 } })
    expect((await undo(action)).status).toBe(200)
    expect({ ...(await readTask(before.id)), rev: before.rev }).toEqual(before)
    expect((await undo(action)).status).toBe(200)
  })

  test('the week of the plan records what a Bot changes and what its undo puts back', async () => {
    const id = randomUUID()
    const day = new Date().toISOString().slice(0, 10)
    const rows = async () => {
      const reader = createPersonalTasksService(mongoPersonalTasks, 'synthetic-key')
      const week = await reader.week(asOwner, { zone: 'UTC', weekStart: 0 })

      return [...week.entries, ...week.exits]
        .filter(({ taskId }) => taskId === id)
        .map(({ cause }) => cause)
    }

    await services().tasks.apply(asOwner, {
      id,
      opId: opId(),
      kind: 'item.create',
      fields: { title: 'Sintética', listId: 'inbox', priority: 'none', due: { date: day } },
    })
    const { edited } = await call(turn(BOT), 'personal_task_update', { id, date: '2199-01-01' })

    expect(await rows()).toEqual(['create', 'edit'])
    expect((await undo((edited!.acted as { id: string }).id)).status).toBe(200)
    expect(await rows()).toEqual(['create', 'restore', 'edit'])
  })

  test('a task the person changed, finished or removed after the Bot is left as they left it', async () => {
    const after = {
      edit: { kind: 'item.edit', fields: { ...taskFields, title: 'Meu', repeat: null } },
      complete: { kind: 'item.complete' },
      remove: { kind: 'item.delete' },
    }

    for (const change of Object.values(after)) {
      const { id } = await newTask()
      const { edited } = await call(turn(BOT), 'personal_task_update', { id, notes: 'Do Bot' })
      const { rev } = (await readTask(id))!

      await services().tasks.apply(asOwner, { ...change, id, baseRev: rev, opId: opId() } as never)
      const theirs = await readTask(id)
      const { id: action } = edited!.acted as { id: string }

      expect((await undo(action)).status).toBe(409)
      expect(await readTask(id)).toEqual(theirs)
    }
  })

  test('My tasks: an edit is a rule’s only while the person lets it, and Full Access keeps the card', async () => {
    const { id } = await newTask()
    const asks = (tool: string) => renameAsks(BOT, scope.userId, tool, { id })
    const last = async () => (await history()).entries[0]?.approval

    await call(turn(BOT), 'personal_task_update', { id, title: 'Um' })
    expect(await last()).toBe('rule')
    expect(await asks('personal_task_update')).toBe(false)
    await http('/alone', 'PUT', { kind: 'task', ask: true })
    for (const name of ['personal_task_create', 'personal_task_update'])
      expect(await asks(name)).toBe(true)
    expect(await asks('personal_tasks_list')).toBe(false)
    await call(turn(BOT), 'personal_task_update', { id, title: 'Dois' })
    expect(await last()).toBe('person')
    await http('/alone', 'PUT', { kind: 'task', ask: false })
    await http('/alone', 'PUT', { off: true })
    expect(await asks('personal_task_update')).toBe(true)
  })

  test('a contact is replaced and restored, and a new one is taken back', async () => {
    const { created } = await call(turn(BOT), 'personal_person_create', {
      name: `Ana ${randomUUID()}`,
      contact: 'ana@exemplo.invalid',
    })
    const id = created!.id as string
    const { updated } = await call(turn(BOT), 'personal_person_update', {
      id,
      contact: 'nova@exemplo.invalid',
    })
    const contact = async () =>
      (await services().people.snapshot(asOwner)).people.find((row) => row.id === id)?.contact

    expect(await contact()).toBe('nova@exemplo.invalid')
    // The first action is no longer the last word on this contact.
    expect((await undo((created!.acted as { id: string }).id)).status).toBe(409)
    expect((await undo((updated!.acted as { id: string }).id)).status).toBe(200)
    expect(await contact()).toBe('ana@exemplo.invalid')
    const other = await call(turn(BOT), 'personal_person_create', {
      name: `Bia ${randomUUID()}`,
      contact: `bia-${randomUUID()}@example.test`,
    })

    expect((await undo((other.created!.acted as { id: string }).id)).status).toBe(200)
    expect(
      (await services().people.snapshot(asOwner)).people.some(
        (row) => row.id === other.created!.id,
      ),
    ).toBe(false)
  })

  test('a Bot face changes at once and goes back, unless it changed again', async () => {
    const done = await face(turn(BOT), 'codaba')
    const id = done?.acted?.id

    expect((await conversation(BOT))?.avatar).toBe('codaba')
    expect((await undo(id)).status).toBe(200)
    expect((await conversation(BOT))?.avatar).toBe('base')
    const again = await face(turn(BOT), 'codaba')

    await agentConversations().updateOne({ sessionId: BOT }, { $set: { avatar: '05-rembrandt' } })
    expect((await undo(again?.acted?.id)).status).toBe(409)
    expect((await conversation(BOT))?.avatar).toBe('05-rembrandt')
    // A photo is deleted once replaced, so it always asks.
    await agentConversations().updateOne({ sessionId: BOT }, { $set: { avatar: 'photo-1' } })
    expect(await face(turn(BOT), 'codaba')).toBeNull()
    expect(await face(turn(ASKING), 'codaba')).toBeNull()
  })

  test('a conversation gets its name back, a Bot is never renamed this way', async () => {
    const { acted } = await rename(turn(TASK), { title: 'Nome novo' })

    expect(await conversation(TASK)).toMatchObject({ title: 'Nome novo', titleManuallySet: true })
    expect((await undo(acted!.id)).status).toBe(200)
    const back = await conversation(TASK)

    expect(back?.title).toBe('Nome antigo')
    expect(back).not.toHaveProperty('titleManuallySet')
    expect(await rename(turn(TASK), { title: 'Outro', session_id: BOT })).toHaveProperty('error')
    expect((await conversation(BOT))?.title).toBe('Vendas')
    expect((await history()).entries).toHaveLength(1)
  })

  test('it asks unless every condition holds', async () => {
    const kinds = [...ALONE_KINDS]
    const all = async (ctx: PreviewToolContext) =>
      Promise.all(kinds.map(async (kind) => may(ctx, kind)))
    const every = (value: boolean) => kinds.map(() => value)

    expect(await all(turn(BOT))).toEqual(every(true))
    expect(await all(turn(BERGA))).toEqual(every(true))
    expect(await all(turn(ASKING))).toEqual(every(false))
    expect(await all(turn(BOT, { actionUndo: undefined }))).toEqual(every(false))
    expect(await all(turn(BOT, { turnKey: undefined }))).toEqual(every(false))
    // The real check of who started the turn: nobody is live here, so nobody is the owner.
    expect(await mayActAlone(turn(BOT), 'note')).toBe(false)
  })

  test('a reply that read a hidden order asks, in Berga and in a Bot', async () => {
    for (const sessionId of [BERGA, BOT]) {
      expect(await may(turn(sessionId), 'note')).toBe(true)
      await markSuspectTurn(sessionId)
      expect(await may(turn(sessionId), 'note')).toBe(false)
      await suspectTurns().deleteOne({ _id: sessionId })
      expect(await may(turn(sessionId), 'note')).toBe(true)
    }
  })

  test('a turn that read something from outside asks, and only that turn', async () => {
    const ctx = turn(BOT)
    const ran: string[] = []
    const [tools] = markOutsideTools(
      [
        {
          definitions: [],
          handlers: () =>
            Object.fromEntries(
              ['personal_notes_find', 'web_search'].map((name) => [
                name,
                () => {
                  ran.push(name)

                  return Promise.resolve({ content: [] })
                },
              ]),
            ),
        },
      ],
      ctx,
    )
    const handlers = tools!.handlers(ctx)

    await handlers.personal_notes_find!({})
    expect(await may(ctx, 'note')).toBe(true)
    await handlers.web_search!({})
    expect(ran).toEqual(['personal_notes_find', 'web_search'])
    expect(await may(ctx, 'note')).toBe(false)
    expect(await may(turn(BOT), 'note')).toBe(true)
    const id = await newNote()
    const { proposed, updated } = await call(ctx, 'personal_note_update', { id, title: 'Trocado' })

    expect(updated).toBeUndefined()
    expect(proposed).toMatchObject({ reason: 'replaces' })
    expect((await readNote(id)).title).toBe('Reunião')
  })

  test('what teammates wrote is from outside, what is only the person’s is not', async () => {
    const marks = async (name: string, args: Record<string, unknown>) => {
      const ctx = turn(BOT)
      const [tools] = markOutsideTools(
        [{ definitions: [], handlers: () => ({ [name]: () => Promise.resolve({ content: [] }) }) }],
        ctx,
      )

      await tools!.handlers(ctx)[name]!(args)

      return !(await may(ctx, 'note'))
    }

    for (const args of [{}, { scope: 'mine' }, { scope: 'team', children: true }])
      expect(await marks('list_recent_conversations', args)).toBe(false)
    for (const scope of ['team', 'all'])
      expect(await marks('list_recent_conversations', { scope })).toBe(true)
    expect(await marks('memory_get', { scope: 'personal', query: 'Ana' })).toBe(false)
    for (const args of [{ query: 'Ana' }, { scope: 'team', query: 'Ana' }, { memoryId: 'm1' }])
      expect(await marks('memory_get', args)).toBe(true)
  })

  test('the runtime own tools, an attachment and a message midway count as outside', async () => {
    const seen = async (
      act: (watch: ReturnType<typeof watchOutside>) => void,
      attached = false,
    ) => {
      const ctx = turn(BOT)

      act(watchOutside({ ...scope, turnKey: ctx.turnKey! }, attached))
      await Bun.sleep(100)

      return !(await may(ctx, 'note'))
    }
    const tool = (name: string) => (watch: ReturnType<typeof watchOutside>) => {
      watch.tool({ toolCallId: 'a', status: 'pending', acpCall: { tool: name } })
      watch.tool({ toolCallId: 'a', status: 'completed' })
    }

    expect(await seen(tool('ToolSearch'))).toBe(false)
    expect(await seen(tool('mcp__nuphos-tools__personal_notes_find'))).toBe(false)
    expect(await seen(tool('WebFetch'))).toBe(true)
    expect(await seen(tool('mcp__other__read'))).toBe(true)
    expect(await seen((watch) => watch.tool({ toolCallId: 'b', status: 'completed' }))).toBe(true)
    expect(await seen((watch) => watch.message())).toBe(true)
    expect(await seen(() => undefined, true)).toBe(true)
  })

  test('the person can ask to be asked, for one kind or for all', async () => {
    const id = await newNote()

    expect(await (await http('/alone', 'PUT', { kind: 'note', ask: true })).json()).toEqual({
      off: false,
      ask: ['note'],
      kinds: [...ALONE_KINDS],
    })
    const { proposed } = await call(turn(BOT), 'personal_note_update', { id, title: 'Trocado' })

    expect(proposed).toBeDefined()
    expect(
      (await call(turn(BOT), 'personal_note_create', { body: 'Nova' })).proposed,
    ).toMatchObject({ reason: 'autosave_off' })
    expect(await may(turn(BOT), 'person')).toBe(true)
    expect(await renameAsks(TASK, scope.userId, 'rename_conversation', {})).toBe(false)
    expect(await (await http('/alone', 'PUT', { off: true })).json()).toEqual({
      off: true,
      ask: ['note'],
      kinds: [...ALONE_KINDS],
    })
    for (const kind of ALONE_KINDS) expect(await may(turn(BOT), kind)).toBe(false)
    expect(await renameAsks(TASK, scope.userId, 'rename_conversation', {})).toBe(true)
    // A new task still names itself, and other tools are not this rule's.
    expect(
      await renameAsks(TASK, scope.userId, 'rename_conversation', { only_if_unnamed: true }),
    ).toBe(false)
    expect(await renameAsks(TASK, scope.userId, 'render_chart', {})).toBe(false)
    expect((await http('/alone', 'PUT', { kind: 'delete_all', ask: false })).status).toBe(400)
  })

  test('only the person, signed in to their app, reads or undoes it', async () => {
    const id = await newNote()
    const { updated } = await call(turn(BOT), 'personal_note_update', { id, title: 'Trocado' })
    const { id: action } = updated!.acted as { id: string }
    const other = { ...scope, userId: teammate.toHexString() }

    expect((await undo(action, other)).status).toBe(404)
    expect((await http(`/actions/${action}`, 'GET', undefined, other)).status).toBe(404)
    for (const held of [{ agentRun: true }, { cliToken: 'token' }, { sessionId: '' }]) {
      expect((await http(`/actions/${action}/undo`, 'POST', {}, scope, held)).status).toBe(403)
      expect((await http('/alone', 'PUT', { off: false }, scope, held)).status).toBe(403)
    }
    expect((await readNote(id)).title).toBe('Trocado')
  })

  test('without its undo on record, nothing saved is replaced', async () => {
    const id = await newNote()
    const actions = aloneActions()

    await actions.drop()
    await actions.db.createCollection('mexerica_alone_actions', {
      validator: { neverThere: { $exists: true } },
    })
    try {
      const ctx = turn(BOT)
      const module = await personalAreasToolModule(ctx, {
        turn: yes,
        area: () => true,
        alone: { asks: asksFirst, actor: actorOf, may },
      })
      const result = await module.handlers(ctx).personal_note_update!({ id, title: 'Trocado' })

      expect(result.isError).toBe(true)
      expect((await readNote(id)).title).toBe('Reunião')
    } finally {
      await actions.drop()
      await setupAloneIndexes()
    }
  })
})
