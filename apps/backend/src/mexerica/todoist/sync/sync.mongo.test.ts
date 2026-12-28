import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb } from '@/lib/db'

import { renameAsks } from '../../act-alone/rename'
import { undoAction } from '../../act-alone/undo'
import { personalAreasToolModule } from '../../personal-areas-tools'

import { createPersonalTasksService, mongoPersonalTasks } from '../../personal-tasks/store'
import { connectionOf, disconnect } from '../connections'
import { BOT, connect, open, owner, reset, restore, teamId, userId } from '../harness.fixture'
import { todoistSyncs } from '../store'
import { PRIVATE_PROJECT } from '../todoist.fixture'
import { todoistToolModule } from '../tools'

import { resolveConflict, setPaused, startSync, stopSync, syncNow, syncOf } from './links'
import { previewSync } from './preview'
import { runDue } from './round'

import type { TodoistProject } from '../api'
import type { FakeAccount, FakeTodoist } from '../todoist.fixture'
import type { Item, Operation } from '../../personal-tasks/model'

const LIST = randomUUID()
const OTHER_LIST = randomUUID()
const PROJECT = 'ana-casa'
const mine = { teamId, userId, server: config.auth.publicBaseUrl }
const service = () => createPersonalTasksService(mongoPersonalTasks, config.auth.jwtSecret ?? '')

let todoist: FakeTodoist
let ana: FakeAccount
const deps = () => ({ fetch: todoist.fetch })

const act = (operation: object) =>
  service().apply(mine, {
    id: randomUUID(),
    opId: `${String(Date.now())}-${randomUUID()}`,
    ...operation,
  } as Operation)
const fields = (title: string, more: object = {}) => ({
  title,
  listId: LIST,
  priority: 'none',
  due: null,
  ...more,
})
const items = async () => (await service().snapshot(mine)).items
const local = async (title: string) => (await items()).find((item) => item.title === title)
const remote = (content: string) => [...ana.tasks.values()].find((task) => task.content === content)

async function add(title: string, more: object = {}) {
  await act({ kind: 'item.create', fields: fields(title, more) })

  return (await local(title))!
}

async function edit(item: Item, change: object) {
  const { title, notes, listId, priority } = item
  const now = (await items()).find((each) => each.id === item.id)!

  await act({
    kind: 'item.edit',
    id: item.id,
    baseRev: now.rev,
    fields: { title, notes, listId, priority, due: null, ...change },
  })
}

async function does(kind: 'item.complete' | 'item.reopen' | 'item.delete', id: string) {
  await act({ kind, id, baseRev: (await items()).find((item) => item.id === id)!.rev })
}

const round = () => syncNow(owner(), deps())

async function start() {
  const choice = { projectId: PROJECT, listId: LIST }
  const { token } = await previewSync(owner(), choice, deps())

  await startSync(owner(), { ...choice, token }, deps())

  return round()
}

/** One task already equal on both sides. */
async function pair(title = 'Comprar café') {
  todoist.addTask(ana, { content: title })
  await start()

  return { item: (await local(title))!, task: remote(title)! }
}

// Real Mongo and the real My tasks; Todoist is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Todoist and My tasks in sync', () => {
  beforeAll(() => open(process.env.TEST_MONGODB_URI))
  afterAll(async () => {
    restore()
    await closeDb()
  })
  beforeEach(async () => {
    todoist = await reset()
    ana = todoist.addAccount('ana')
    await act({ kind: 'list.create', id: LIST, name: 'Casa' })
    await act({ kind: 'list.create', id: OTHER_LIST, name: 'Outra' })
    await connect(todoist, ana, 'sync')
  })

  describe('turning it on', () => {
    test('the preview shows what would be copied and writes nothing', async () => {
      todoist.addTask(ana, { content: 'Do Todoist' })
      todoist.addTask(ana, {
        content: 'Toda semana',
        due: { date: '2027-01-04', is_recurring: true },
      })
      await add('Da Mexerica')
      await add('Nos dois')
      todoist.addTask(ana, { content: 'Nos dois' })
      const before = JSON.stringify(await items())
      const preview = await previewSync(owner(), { projectId: PROJECT, listId: LIST }, deps())

      expect(preview).toMatchObject({
        toMexerica: { count: 1, titles: ['Do Todoist'] },
        toTodoist: { count: 1, titles: ['Da Mexerica'] },
        joined: 1,
        differing: 0,
        held: [{ side: 'todoist', title: 'Toda semana', reason: 'repeats' }],
        fits: true,
      })
      expect(JSON.stringify(await items())).toBe(before)
      expect(todoist.sent()).toEqual([])
      expect(await syncOf(owner())).toBeNull()
    })

    test('it starts only for what was shown', async () => {
      const choice = { projectId: PROJECT, listId: LIST }
      const { token } = await previewSync(owner(), choice, deps())

      todoist.addTask(ana, { content: 'Chegou depois' })
      await expect(startSync(owner(), { ...choice, token }, deps())).rejects.toMatchObject({
        code: 'todoist_preview_changed',
      })
      expect(await syncOf(owner())).toBeNull()
    })

    test('connecting the Bots turns no sync on, and the sync gives the Bots nothing', async () => {
      await connect(todoist, ana, 'bots')
      expect(await syncOf(owner())).toBeNull()
      await disconnect(owner(), 'bots', deps())
      await pair()
      expect(await connectionOf(owner(), 'bots')).toBeNull()
      const tool = todoistToolModule({
        enabled: () => true,
        source: (sessionId) => Promise.resolve({ sessionId, userId, teamId }),
        membership: () => Promise.resolve(0),
        place: () => Promise.resolve('chat'),
        card: () => Promise.resolve('approved'),
        todoist: deps(),
      }).handlers({ userId, teamId, sessionId: 'todoist-bot-1' } as never).todoist_projects!

      expect(JSON.stringify(await tool({}))).toContain('todoist_not_connected')
    })
  })

  describe('both ways', () => {
    test('creation: each side gets the other’s tasks, once', async () => {
      await start()
      todoist.addTask(ana, {
        content: 'Do Todoist',
        description: 'com nota',
        priority: 4,
        due: { date: '2027-01-10' },
      })
      await add('Da Mexerica', { priority: 'low', due: { date: '2027-02-01' } })
      const view = await round()

      expect(view).toMatchObject({ linked: 2, problem: null, conflicts: [], held: [] })
      expect(await local('Do Todoist')).toMatchObject({
        listId: LIST,
        notes: 'com nota',
        priority: 'high',
        due: { date: '2027-01-10' },
      })
      expect(remote('Da Mexerica')).toMatchObject({
        project_id: PROJECT,
        priority: 2,
        due: { date: '2027-02-01' },
      })
      const sent = todoist.sent().length

      await round()
      await round()
      expect(todoist.sent()).toHaveLength(sent)
      expect(await items()).toHaveLength(2)
      expect(ana.tasks.size).toBe(2)
    })

    test('a time goes across as the same moment, and comes back unchanged', async () => {
      todoist.addTask(ana, {
        content: 'Fixo',
        due: { date: '2027-01-10T13:00:00.000000Z', timezone: 'Europe/Madrid' },
      })
      todoist.addTask(ana, { content: 'Local', due: { date: '2027-01-10T09:30:00.000000' } })
      await start()
      expect((await local('Fixo'))?.due).toMatchObject({
        time: '14:00',
        zone: 'Europe/Madrid',
        instant: '2027-01-10T13:00:00.000Z',
      })
      expect((await local('Local'))?.due).toMatchObject({
        time: '09:30',
        zone: 'America/Sao_Paulo',
      })
      await add('Daqui', {
        due: { date: '2027-03-01', time: '08:00', zone: 'America/Sao_Paulo' },
      })
      await round()
      expect(remote('Daqui')?.due).toMatchObject({
        date: '2027-03-01T11:00:00Z',
        timezone: 'America/Sao_Paulo',
      })
      const sent = todoist.sent().length

      await round()
      expect(todoist.sent()).toHaveLength(sent)
    })

    test('editing: the changed field goes to the other side, and only it', async () => {
      const { item, task } = await pair()

      await edit(item, { title: 'Comprar chá' })
      await round()
      expect(task.content).toBe('Comprar chá')
      expect(todoist.sent().at(-1)).toMatchObject({
        type: 'item_update',
        args: { id: task.id, content: 'Comprar chá' },
      })
      expect(Object.keys(todoist.sent().at(-1)!.args)).toEqual(['id', 'content'])
      task.description = 'sem açúcar'
      await round()
      expect(await local('Comprar chá')).toMatchObject({ id: item.id, notes: 'sem açúcar' })
    })

    test('completing and reopening go both ways', async () => {
      const { item, task } = await pair()
      const done = async () => (await items())[0]!.completedAt !== null

      await does('item.complete', item.id)
      await round()
      expect(task.checked).toBe(true)
      await does('item.reopen', item.id)
      await round()
      expect(task.checked).toBe(false)
      Object.assign(task, { checked: true, completed_at: new Date().toISOString() })
      await round()
      expect(await done()).toBe(true)
      Object.assign(task, { checked: false, completed_at: null })
      await round()
      expect(await done()).toBe(false)
      expect(ana.tasks.size).toBe(1)
      expect(await items()).toHaveLength(1)
    })
  })

  describe('a Bot in My tasks', () => {
    const asks = async () => [
      await renameAsks(BOT, userId, 'personal_task_create', {}),
      await renameAsks(BOT, userId, 'personal_task_update', {}),
    ]
    const botEdits = async (id: string, change: object) => {
      const ctx = { teamId, userId, sessionId: BOT, turnKey: randomUUID(), locale: 'pt-BR' }
      const yes = () => Promise.resolve(true)
      const { handlers } = await personalAreasToolModule(ctx, { turn: yes, area: yes })
      const { content } = await handlers(ctx).personal_task_update!({ id, ...change })

      return JSON.parse((content as { text: string }[])[0]!.text) as {
        edited: { acted: { id: string } }
      }
    }

    test('it asks from the start of the sync until it is turned off, the pause included', async () => {
      expect(await asks()).toEqual([false, false])
      const { item } = await pair()

      expect(await asks()).toEqual([true, true])
      await setPaused(owner(), true)
      expect(await asks()).toEqual([true, true])
      // Why the pause asks too: what is approved meanwhile goes out once the sync goes on.
      await botEdits(item.id, { title: 'Comprar chá' })
      expect(remote('Comprar chá')).toBeUndefined()
      await setPaused(owner(), false)
      await round()
      expect(remote('Comprar chá')).toBeDefined()
      await stopSync(owner())
      expect(await asks()).toEqual([false, false])
    })

    test('an approved edit reaches Todoist, and its undo gives both sides the old text back', async () => {
      const { item, task } = await pair()
      const { edited } = await botEdits(item.id, { title: 'Comprar chá' })

      await round()
      expect(ana.tasks.get(task.id)?.content).toBe('Comprar chá')
      await undoAction({ teamId, userId }, edited.acted.id)
      await round()
      expect(ana.tasks.get(task.id)?.content).toBe('Comprar café')
      expect(await local('Comprar café')).toBeDefined()
    })
  })

  describe('changed on both sides', () => {
    test('different fields come together', async () => {
      const { item, task } = await pair()

      await edit(item, { title: 'Comprar chá' })
      task.priority = 4
      expect((await round()).conflicts).toEqual([])
      expect(task).toMatchObject({ content: 'Comprar chá', priority: 4 })
      expect((await items())[0]).toMatchObject({ title: 'Comprar chá', priority: 'high' })
    })

    test.each(['mexerica', 'todoist'] as const)(
      'the same field stops, shows both, and the person keeps %s',
      async (keep) => {
        const { item, task } = await pair()

        await edit(item, { title: 'Versão daqui' })
        task.content = 'Versão de lá'
        const { conflicts } = await round()

        expect(conflicts).toMatchObject([
          { field: 'title', mexerica: 'Versão daqui', todoist: 'Versão de lá' },
        ])
        expect((await round()).conflicts).toHaveLength(1)
        expect(task.content).toBe('Versão de lá')
        expect((await items())[0]?.title).toBe('Versão daqui')
        const { pairId, field, token } = conflicts[0]!

        await resolveConflict(owner(), { pairId, field, token, keep })
        expect((await round()).conflicts).toEqual([])
        const kept = keep === 'mexerica' ? 'Versão daqui' : 'Versão de lá'

        expect(task.content).toBe(kept)
        expect((await items())[0]?.title).toBe(kept)
      },
    )

    test('an answer about older versions is refused, and a newer edit asks again', async () => {
      const { item, task } = await pair()

      await edit(item, { title: 'A' })
      task.content = 'B'
      const [first] = (await round()).conflicts

      task.content = 'C'
      await resolveConflict(owner(), { ...first!, keep: 'mexerica' })
      const [second] = (await round()).conflicts

      expect(second).toMatchObject({ mexerica: 'A', todoist: 'C' })
      await expect(resolveConflict(owner(), { ...first!, keep: 'todoist' })).rejects.toMatchObject({
        code: 'todoist_conflict_changed',
      })
    })

    test('an edit made here while a round runs is not written over', async () => {
      const { item, task } = await pair()

      await add('Outra')
      task.content = 'De lá'
      todoist.meanwhile(async () => {
        todoist.meanwhile(null)
        await edit(item, { title: 'Agora mesmo' })
      })
      await round()
      expect(await local('Agora mesmo')).toBeDefined()
      expect((await round()).conflicts).toMatchObject([
        { mexerica: 'Agora mesmo', todoist: 'De lá' },
      ])
    })
  })

  describe('nothing is erased', () => {
    test('deleting on one side keeps the other, which is not copied back', async () => {
      const { item } = await pair('Some daqui')
      const other = todoist.addTask(ana, { content: 'Some de lá' })

      await round()
      await does('item.delete', item.id)
      ana.tasks.delete(other.id)
      const view = await round()

      await round()
      expect(view).toMatchObject({
        linked: 0,
        ended: { mexerica_deleted: 1, todoist_deleted: 1 },
      })
      expect(remote('Some daqui')).toBeDefined()
      expect(await local('Some de lá')).toBeDefined()
      expect(await local('Some daqui')).toBeUndefined()
      expect(remote('Some de lá')).toBeUndefined()
      expect(todoist.sent().map(({ type }) => type)).not.toContain('item_delete')
    })

    test('moved away, a task leaves the sync; moved back, it goes on', async () => {
      const { item, task } = await pair()

      task.project_id = 'ana-work'
      expect(await round()).toMatchObject({ linked: 0, ended: { todoist_moved: 1 } })
      task.project_id = PROJECT
      expect(await round()).toMatchObject({ linked: 1, ended: {} })
      await edit(item, { listId: OTHER_LIST })
      expect(await round()).toMatchObject({ linked: 0, ended: { mexerica_moved: 1 } })
      expect(await items()).toHaveLength(1)
      expect(ana.tasks.size).toBe(1)
    })

    test('a project shared with others is refused, and shared later it stops, erasing nothing', async () => {
      const project = ana.projects.find(({ id }) => id === PROJECT)!

      project.is_shared = true
      await expect(
        previewSync(owner(), { projectId: PROJECT, listId: LIST }, deps()),
      ).rejects.toMatchObject({ code: 'todoist_project_shared' })
      project.is_shared = false
      await pair()
      project.is_shared = true
      todoist.addTask(ana, { content: 'De outra pessoa' })
      await add('Só minha')
      const sent = todoist.sent().length

      expect(await round()).toMatchObject({ problem: 'project_shared', linked: 1 })
      expect(await local('De outra pessoa')).toBeUndefined()
      expect(todoist.sent()).toHaveLength(sent)
      expect(await local('Comprar café')).toBeDefined()
      // Private again, it waits: what others wrote comes in only after a new preview.
      project.is_shared = false
      await expect(setPaused(owner(), false)).rejects.toMatchObject({
        code: 'todoist_preview_needed',
      })
      expect(await runDue({ ...deps(), now: () => Date.now() + 86_400_000 })).toBe(0)
      expect(await local('De outra pessoa')).toBeUndefined()
      expect(await syncOf(owner())).toMatchObject({ state: 'paused', problem: 'project_shared' })
      await stopSync(owner())
      const choice = { projectId: PROJECT, listId: LIST }
      const { token, toMexerica } = await previewSync(owner(), choice, deps())

      expect(toMexerica.titles).toEqual(['De outra pessoa'])
      await startSync(owner(), { ...choice, token }, deps())
      expect(await round()).toMatchObject({ problem: null, linked: 3 })
    })

    test('a project a whole Todoist team, or anyone, can open is refused as a shared one', async () => {
      const project = ana.projects.find(({ id }) => id === PROJECT)!

      for (const visibility of ['team', 'public', 'something-new']) {
        project.access = { visibility }
        await expect(
          previewSync(owner(), { projectId: PROJECT, listId: LIST }, deps()),
        ).rejects.toMatchObject({ code: 'todoist_project_shared' })
      }
      project.access = { visibility: 'restricted' }
      await pair()
      project.access = { visibility: 'team' }
      expect(await round()).toMatchObject({ problem: 'project_shared', state: 'paused' })
    })

    test('a public project is refused as a shared one, and a private one syncs whatever its link key', async () => {
      const project = ana.projects.find(({ id }) => id === PROJECT)!

      project.public_access = true
      await expect(
        previewSync(owner(), { projectId: PROJECT, listId: LIST }, deps()),
      ).rejects.toMatchObject({ code: 'todoist_project_shared' })
      project.public_access = false
      project.public_key = 'k'
      await pair()
      project.public_key = ''
      expect(await round()).toMatchObject({ problem: null, state: 'active' })
      project.public_access = true
      expect(await round()).toMatchObject({ problem: 'project_shared', state: 'paused' })
    })

    test('a team project anyone can join by its link is refused, and one whose link goes on stops', async () => {
      const project = ana.projects.find(({ id }) => id === PROJECT)!

      project.is_link_sharing_enabled = true
      await expect(
        previewSync(owner(), { projectId: PROJECT, listId: LIST }, deps()),
      ).rejects.toMatchObject({ code: 'todoist_project_shared' })
      project.is_link_sharing_enabled = false
      await pair()
      project.is_link_sharing_enabled = true
      expect(await round()).toMatchObject({ problem: 'project_shared', state: 'paused' })
    })

    test('a project that does not say it is private is refused, and one that stops saying it stops', async () => {
      const project = ana.projects.find(({ id }) => id === PROJECT)!
      const silent: Partial<TodoistProject>[] = [
        { is_shared: undefined },
        { public_access: undefined },
        { access: undefined },
        { access: null },
        { access: {} },
      ]

      for (const missing of silent) {
        Object.assign(project, PRIVATE_PROJECT, missing)
        await expect(
          previewSync(owner(), { projectId: PROJECT, listId: LIST }, deps()),
        ).rejects.toMatchObject({ code: 'todoist_project_shared' })
      }
      Object.assign(project, PRIVATE_PROJECT)
      await pair()
      project.access = undefined
      expect(await round()).toMatchObject({ problem: 'project_shared', state: 'paused' })
    })

    test('a project or list that is gone stops the sync instead of ending every pair', async () => {
      await pair()
      const project = ana.projects.find(({ id }) => id === PROJECT)!

      project.is_archived = true
      expect(await round()).toMatchObject({ problem: 'project_missing', linked: 1 })
      project.is_archived = false
      const { lists } = await service().snapshot(mine)

      await act({
        kind: 'list.delete',
        id: LIST,
        baseRev: lists.find(({ id }) => id === LIST)!.rev,
        moveToInbox: true,
      })
      expect(await round()).toMatchObject({ problem: 'list_missing', linked: 1 })
      expect(await items()).toHaveLength(1)
      expect(ana.tasks.size).toBe(1)
    })

    test('turned off and on again, both sides keep every task and none is doubled', async () => {
      const { task } = await pair()

      await stopSync(owner())
      task.priority = 4
      expect(await items()).toHaveLength(1)
      expect(ana.tasks.size).toBe(1)
      const view = await start()

      expect(view).toMatchObject({ linked: 1, conflicts: [{ field: 'priority' }] })
      expect(await items()).toHaveLength(1)
      expect(ana.tasks.size).toBe(1)
    })

    test('removed in Todoist, it waits for a new sign-in and then goes on', async () => {
      const { item, task } = await pair()

      todoist.revokeAll()
      await edit(item, { title: 'Enquanto isso' })
      expect(await round()).toMatchObject({ problem: 'reconnect', linked: 1 })
      expect(await items()).toHaveLength(1)
      await expect(connect(todoist, todoist.addAccount('bia'), 'sync')).rejects.toMatchObject({
        code: 'todoist_other_account',
      })
      await connect(todoist, ana, 'sync')
      expect(await round()).toMatchObject({ problem: null, linked: 1 })
      expect(task.content).toBe('Enquanto isso')
    })

    test('disconnecting ends the sync and leaves the tasks', async () => {
      await pair()
      await disconnect(owner(), 'sync', deps())
      expect(await syncOf(owner())).toBeNull()
      expect(await items()).toHaveLength(1)
      expect(ana.tasks.size).toBe(1)
    })
  })

  describe('interrupted', () => {
    test('a lost answer never creates a second task, even rounds later', async () => {
      await start()
      const item = await add('Uma só')

      todoist.lose('/api/v1/sync', 2)
      await round()
      expect(ana.tasks.size).toBe(1)
      expect((await todoistSyncs().findOne({}))?.pairs[0]?.state).toBe('creating_todoist')
      await edit(item, { title: 'Uma só, editada' })
      await round()
      await round()
      expect(ana.tasks.size).toBe(1)
      expect(remote('Uma só, editada')).toBeDefined()
      expect(await items()).toHaveLength(1)
    })

    test('a lost creation already edited in Todoist is still the same task', async () => {
      await start()
      await add('Uma só')
      todoist.lose('/api/v1/sync', 2)
      await round()
      remote('Uma só')!.content = 'Editada lá'
      await round()
      await round()
      expect(ana.tasks.size).toBe(1)
      expect((await items()).map(({ title }) => title)).toEqual(['Editada lá'])
    })

    test('deleted here before the lost creation was known, it does not come back', async () => {
      await start()
      const item = await add('Desisti')

      todoist.lose('/api/v1/sync', 2)
      await round()
      await does('item.delete', item.id)
      await round()
      await round()
      expect(await items()).toEqual([])
      expect(ana.tasks.size).toBe(1)
    })

    test('a lost answer to an edit settles by itself', async () => {
      const { item, task } = await pair()

      await edit(item, { title: 'Editada' })
      todoist.lose('/api/v1/sync', 2)
      await round()
      expect(await round()).toMatchObject({ conflicts: [], linked: 1, problem: null })
      expect(task.content).toBe('Editada')
    })

    test('paused in the middle of a round, it writes nothing more', async () => {
      await start()
      await add('Vai')
      todoist.addTask(ana, { content: 'Não vem' })
      todoist.meanwhile(async () => {
        todoist.meanwhile(null)
        await setPaused(owner(), true)
      })
      await round()
      expect(await local('Não vem')).toBeUndefined()
      await expect(round()).rejects.toMatchObject({ code: 'todoist_sync_paused' })
      await setPaused(owner(), false)
      expect(await round()).toMatchObject({ linked: 2 })
      expect(ana.tasks.size).toBe(2)
      expect(await items()).toHaveLength(2)
    })

    test('an outage waits longer each time, is told after a while, and passes', async () => {
      await pair()
      todoist.fail('/api/v1/tasks')
      expect((await round()).problem).toBeNull()
      await round()
      expect((await round()).problem).toBe('failed')
      const { nextAt } = (await todoistSyncs().findOne({}))!

      expect(nextAt.getTime() - Date.now()).toBeGreaterThan(10 * 60_000)
      expect(await runDue(deps())).toBe(0)
      todoist.fail(null)
      expect(await round()).toMatchObject({ problem: null, linked: 1 })
    })

    test('two rounds never run together', async () => {
      await start()
      await add('Uma só')
      const results = await Promise.allSettled([round(), round()])

      expect(results.filter(({ status }) => status === 'fulfilled').length).toBeGreaterThan(0)
      await round()
      expect(ana.tasks.size).toBe(1)
    })
  })

  describe('what stays out', () => {
    test('repeating tasks, subtasks and appointments are listed, not copied', async () => {
      const parent = todoist.addTask(ana, { content: 'Mãe' })

      todoist.addTask(ana, { content: 'Filha', parent_id: parent.id })
      todoist.addTask(ana, { content: 'x'.repeat(301) })
      await add('Consulta', { type: 'appointment' })
      await add('Todo dia', { due: { date: '2027-01-01' }, repeat: { every: 'day', interval: 1 } })
      const { held, linked } = await start()

      expect(linked).toBe(1)
      expect(held.map(({ reason }) => reason).toSorted((a, b) => a.localeCompare(b))).toEqual([
        'appointment',
        'repeats',
        'subtask',
        'too_long',
      ])
    })

    test('a task Todoist refuses is told, and tried again only when it changes', async () => {
      await start()
      const item = await add('REFUSE isto')

      await round()
      const sent = todoist.sent().length

      expect((await round()).held).toMatchObject([{ reason: 'refused' }])
      expect(todoist.sent()).toHaveLength(sent)
      await edit(item, { title: 'Agora sim' })
      await round()
      expect(remote('Agora sim')).toBeDefined()
    })
  })
})
