import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { SUPPORTED_LANGUAGES } from '../error-copy'

import {
  accountView,
  connectionOf,
  disconnect,
  projectsOf,
  setBot,
  setProjects,
} from './connections'
import { deleteLine } from './delete-card'
import { reconcileTodoistDepartures } from './departures'
import { saveDraftAccess } from './draft-access'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import {
  BOT,
  connect,
  initiator,
  open,
  OTHER_BOT,
  otherId,
  owner,
  reset,
  restore,
  seedTeam,
  teamId,
  userId,
} from './harness.fixture'
import { createTodoistRoutes } from './routes'
import { todoistClients, todoistConnections, todoistPending } from './store'
import { tasksFor } from './tasks'
import { TODOIST_TOOL_NAMES, todoistToolModule } from './tools'

import type { TurnPlace } from './place'
import type { FakeAccount, FakeTodoist } from './todoist.fixture'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { CardOutcome } from '../computer-access/access-card'
import type { DeleteTarget } from './deletion'

let todoist: FakeTodoist
let ana: FakeAccount
let asked: DeleteTarget[]
let onCard: () => Promise<CardOutcome>
let place: TurnPlace
const deps = () => ({ fetch: todoist.fetch })

const person = {
  userId,
  teamId,
  sessionId: BOT,
  turnOrigin: 'user',
  turnHuman: true,
  bergaRole: 'member',
} as unknown as PreviewToolContext

const toolbox = () =>
  todoistToolModule({
    enabled: () => true,
    source: (sessionId) =>
      Promise.resolve({ sessionId, userId: sessionId === BOT ? userId : otherId, teamId }),
    membership: () => Promise.resolve(0),
    place: () => Promise.resolve(place),
    card: (_ctx, target) => {
      asked.push(target)

      return onCard()
    },
    todoist: deps(),
  })

/** One tool call by the Bot: its answer, or its error as text. */
async function use(name: string, args: object = {}, ctx = person): Promise<any> {
  const result = await toolbox().handlers(ctx)[name]!(args as Record<string, unknown>)
  const text = (result.content[0] as { text: string }).text

  return result.isError ? text : JSON.parse(text)
}

async function allowed(
  effects: ('read' | 'create' | 'edit' | 'delete')[],
  projects = ['ana-casa'],
) {
  await connect(todoist, ana, 'bots')
  await setProjects(owner(), { allProjects: false, projectIds: projects })
  await setBot(owner(), BOT, effects)
}

const ALL = ['read', 'create', 'edit', 'delete'] as const

// Real Mongo, never the default database; Todoist is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Todoist on MongoDB', () => {
  beforeAll(() => open(process.env.TEST_MONGODB_URI))
  afterAll(async () => {
    delete process.env.MEXERICA_TODOIST
    restore()
    await closeDb()
  })
  beforeEach(async () => {
    delete process.env.MEXERICA_TODOIST
    todoist = await reset()
    ana = todoist.addAccount('ana')
    asked = []
    place = 'chat'
    onCard = () => Promise.resolve('approved')
  })

  describe('access from a private draft', () => {
    const channelId = 'todoist-draft-channel'

    beforeEach(async () => {
      await agentConversations().deleteOne({ sessionId: channelId })
      await agentConversations().insertOne({
        sessionId: channelId,
        userId,
        teamId,
        kind: 'channel',
        generalAccess: 'none',
        agentSessionIds: [BOT],
        participantIds: [userId],
      } as never)
    })

    test('adds the chosen project and only changes the current Bot’s effects', async () => {
      const { account } = await connect(todoist, ana, 'bots')
      const other = { botId: 'another-owned-bot', effects: ['edit' as const] }

      await todoistConnections().updateOne(
        { teamId, userId, purpose: 'bots' },
        {
          $set: { bots: [other], projectIds: ['kept-project'] },
        },
      )
      const latest = accountView((await connectionOf(owner(), 'bots'))!)
      const saved = await saveDraftAccess(
        owner(),
        {
          channelId,
          botId: BOT,
          projectId: 'ana-casa',
          revision: latest.accessRevision,
          effects: ['read', 'create'],
        },
        deps(),
      )

      expect(saved.accountKey).toBe(account.accountKey)
      expect(saved.bots).toEqual([other, { botId: BOT, effects: ['read', 'create'] }])
      expect(saved.projectIds).toEqual(['kept-project', 'ana-casa'])
      await expect(
        saveDraftAccess(
          owner(),
          {
            channelId,
            botId: BOT,
            projectId: 'ana-casa',
            revision: latest.accessRevision,
            effects: ['read'],
          },
          deps(),
        ),
      ).rejects.toMatchObject({ code: 'connection_policy_changed' })
    })

    test('rejects shared chats, another person’s Bot, and projects missing from Todoist', async () => {
      const { account } = await connect(todoist, ana, 'bots')
      const input = {
        channelId,
        botId: BOT,
        projectId: 'ana-casa',
        revision: account.accessRevision,
        effects: ['read' as const],
      }

      await expect(
        saveDraftAccess(owner(), { ...input, projectId: 'missing' }, deps()),
      ).rejects.toMatchObject({ code: 'todoist_project_missing' })
      await agentConversations().updateOne(
        { sessionId: channelId },
        {
          $set: { participantIds: [userId, otherId] },
        },
      )
      await expect(saveDraftAccess(owner(), input, deps())).rejects.toMatchObject({
        code: 'todoist_bot_invalid',
      })
      await agentConversations().updateOne(
        { sessionId: channelId },
        {
          $set: { participantIds: [userId], agentSessionIds: [OTHER_BOT] },
        },
      )
      await expect(
        saveDraftAccess(owner(), { ...input, botId: OTHER_BOT }, deps()),
      ).rejects.toMatchObject({ code: 'todoist_bot_invalid' })
      expect((await connectionOf(owner(), 'bots'))?.bots).toEqual([])
    })
  })

  describe('connecting', () => {
    test('a sign-in ends in a sealed authorization with no Bot and no project allowed', async () => {
      const { account, purpose } = await connect(todoist, ana, 'bots')

      expect(purpose).toBe('bots')
      expect(account).toMatchObject({
        email: 'ana@example.com',
        status: 'active',
        readOnly: false,
        bots: [],
        allProjects: false,
        projectIds: [],
      })
      const stored = JSON.stringify([
        await todoistConnections().findOne({}),
        await todoistClients().findOne({}),
      ])

      expect(stored).not.toMatch(/access\d|refresh\d|tdd_/u)
      expect(await todoistPending().countDocuments({})).toBe(0)
    })

    test('the two authorizations are apart: only the Bots’ may delete, and each ends alone', async () => {
      await connect(todoist, ana, 'bots')
      await connect(todoist, ana, 'sync')
      expect(
        [...todoist.clients.values()]
          .map(({ scope }) => scope)
          .toSorted((a, b) => a.length - b.length),
      ).toEqual(['data:read_write', 'data:read_write data:delete'])
      expect(await disconnect(owner(), 'bots', deps())).toEqual({ revoked: true })
      expect(await connectionOf(owner(), 'bots')).toBeNull()
      expect((await projectsOf(owner(), 'sync', deps())).map(({ name }) => name)).toContain('Casa')
    })

    test('a sign-in is finished only by the app and the person that started it, and once', async () => {
      const started = await startSignIn({ teamId, userId, purpose: 'bots', initiator }, deps())
      const consent = todoist.approve(started.authorizeUrl, ana)
      const returned = await finishCallback(consent, deps())

      if ('error' in returned) throw new Error(returned.error)
      const claim = { teamId, userId, initiator, ...returned }

      expect(await finishCallback(consent, deps())).toEqual({ error: 'todoist_not_found' })
      for (const wrong of [{ initiator: 'x'.repeat(43) }, { userId: otherId }, { code: 'other' }]) {
        await expect(completeSignIn({ ...claim, ...wrong }, deps())).rejects.toMatchObject({
          code: 'todoist_not_ready',
        })
      }
      await completeSignIn(claim, deps())
      await expect(completeSignIn(claim, deps())).rejects.toMatchObject({
        code: 'todoist_not_ready',
      })
    })

    test('a refusal at Todoist keeps nothing', async () => {
      const started = await startSignIn({ teamId, userId, purpose: 'bots', initiator }, deps())
      const state = new URL(started.authorizeUrl).searchParams.get('state')!

      expect(await finishCallback({ state, error: 'access_denied' }, deps())).toEqual({
        error: 'access_denied',
      })
      expect(await todoistPending().countDocuments({})).toBe(0)
      expect(await todoistConnections().countDocuments({})).toBe(0)
    })

    test('read-only access serves a Bot that reads, and is refused for the sync', async () => {
      const { account } = await connect(todoist, ana, 'bots', true)

      expect(account.readOnly).toBe(true)
      await setProjects(owner(), { allProjects: true, projectIds: [] })
      await setBot(owner(), BOT, [...ALL])
      expect((await use('todoist_projects')).readOnly).toBe(true)
      expect(await use('todoist_create_task', { title: 'x', projectId: 'ana-casa' })).toStartWith(
        'todoist_read_only',
      )
      await expect(connect(todoist, ana, 'sync', true)).rejects.toThrow('todoist_read_only')
      expect(await connectionOf(owner(), 'sync')).toBeNull()
    })

    test('connecting the same account again keeps the choices; another account starts over', async () => {
      await allowed(['read'])
      expect((await connect(todoist, ana, 'bots')).account).toMatchObject({
        projectIds: ['ana-casa'],
        bots: [{ botId: BOT, effects: ['read'] }],
      })
      const bia = todoist.addAccount('bia')

      expect((await connect(todoist, bia, 'bots')).account).toMatchObject({
        email: 'bia@example.com',
        projectIds: [],
        bots: [],
      })
      expect(await todoistConnections().countDocuments({})).toBe(1)
    })
  })

  describe('keeping the authorization', () => {
    test('a lapsed token is renewed once, even when several calls need it together', async () => {
      await allowed(['read'])
      todoist.lapse()
      todoist.calls.length = 0
      const answers = await Promise.all([1, 2, 3].map(() => use('todoist_projects')))

      expect(answers.every((answer) => answer.projects.length === 1)).toBe(true)
      expect(todoist.calls.filter(({ path }) => path === '/oauth/access_token')).toHaveLength(1)
    })

    test('removed in Todoist, it asks to connect again and drops the tokens', async () => {
      await allowed(['read'])
      todoist.revokeAll()
      expect(await use('todoist_projects')).toStartWith('todoist_reconnect')
      const row = await connectionOf(owner(), 'bots')

      expect(row).toMatchObject({ status: 'reconnect', bots: [{ botId: BOT }] })
      expect(row?.grant).toBeUndefined()
      await connect(todoist, ana, 'bots')
      expect((await use('todoist_projects')).projects).toHaveLength(1)
    })

    test('an outage while renewing is not taken for a revocation', async () => {
      await allowed(['read'])
      todoist.lapse()
      todoist.fail('/oauth/access_token')
      expect(await use('todoist_projects')).toStartWith('todoist_busy')
      todoist.fail(null)
      expect((await use('todoist_projects')).projects).toHaveLength(1)
    })

    test('disconnecting revokes at Todoist, and says so when Todoist does not confirm', async () => {
      await connect(todoist, ana, 'bots')
      expect(await disconnect(owner(), 'bots', deps())).toEqual({ revoked: true })
      expect(todoist.live()).toBe(0)
      expect(todoist.renewable()).toBe(0)
      await connect(todoist, ana, 'bots')
      todoist.fail('/api/v1/revoke')
      expect(await disconnect(owner(), 'bots', deps())).toEqual({ revoked: false })
      expect(await connectionOf(owner(), 'bots')).toBeNull()
    })

    test('disconnecting after the access lapsed still ends the renewal', async () => {
      await connect(todoist, ana, 'bots')
      const later = { ...deps(), now: () => Date.now() + 2 * 3_600_000 }

      todoist.lapse()
      expect(await disconnect(owner(), 'bots', later)).toEqual({ revoked: true })
      expect([todoist.live(), todoist.renewable()]).toEqual([0, 0])
    })

    test('a renewal that survives the disconnect is not called revoked', async () => {
      await connect(todoist, ana, 'bots')
      todoist.ignoreRenewalRevocation()
      expect(await disconnect(owner(), 'bots', deps())).toEqual({ revoked: false })
      expect(todoist.live()).toBe(0)
      expect(await connectionOf(owner(), 'bots')).toBeNull()
    })

    test('no answer about the renewal is not a confirmation', async () => {
      await connect(todoist, ana, 'bots')
      todoist.fail('/oauth/access_token')
      expect(await disconnect(owner(), 'bots', deps())).toEqual({ revoked: false })
      expect(todoist.live()).toBe(0)
    })

    test('disconnecting one use leaves the other renewing', async () => {
      await connect(todoist, ana, 'bots')
      await connect(todoist, ana, 'sync')
      expect(await disconnect(owner(), 'bots', deps())).toEqual({ revoked: true })
      todoist.lapse()
      expect((await projectsOf(owner(), 'sync', deps())).length).toBeGreaterThan(0)
    })

    test('someone who left the team keeps no connection there', async () => {
      await connect(todoist, ana, 'bots')
      await connect(todoist, ana, 'sync')
      await seedTeam([{ userId, ended: true }, { userId: otherId }])
      expect(await reconcileTodoistDepartures()).toBe(1)
      expect(await todoistConnections().countDocuments({})).toBe(0)
    })
  })

  describe('what a Bot may do', () => {
    test('each action needs its own permission', async () => {
      const task = todoist.addTask(ana, { content: 'Comprar café' })
      const attempts = {
        read: ['todoist_task', { taskId: task.id }],
        create: ['todoist_create_task', { title: 'Nova', projectId: 'ana-casa' }],
        edit: ['todoist_edit_task', { taskId: task.id, title: 'Comprar chá' }],
        delete: ['todoist_delete_task', { taskId: task.id }],
      } as const

      for (const effect of ALL) {
        await allowed(ALL.filter((each) => each !== effect))
        const [name, args] = attempts[effect]

        expect(await use(name, args)).toStartWith('todoist_not_allowed')
      }
      expect(todoist.sent()).toEqual([])
      expect(asked).toEqual([])
    })

    test('only a Bot of the person may be allowed, and only their Bots are answered', async () => {
      await connect(todoist, ana, 'bots')
      await expect(setBot(owner(), OTHER_BOT, ['read'])).rejects.toMatchObject({
        code: 'todoist_bot_invalid',
      })
      await setBot(owner(), BOT, ['read'])
      const elsewhere = { ...person, sessionId: OTHER_BOT } as PreviewToolContext
      const shared = { ...person, conversationOwnerUserId: otherId } as PreviewToolContext

      expect(await use('todoist_projects', {}, elsewhere)).toStartWith('Todoist is used only')
      expect(await use('todoist_projects', {}, shared)).toStartWith('Todoist is used only')
    })

    test('where others may ask or read, nothing is answered or done', async () => {
      const task = todoist.addTask(ana, { content: 'Rascunho' })

      await allowed([...ALL])
      place = null
      for (const [name, args] of [
        ['todoist_projects', {}],
        ['todoist_task', { taskId: task.id }],
        ['todoist_create_task', { title: 'x', projectId: 'ana-casa' }],
        ['todoist_delete_task', { taskId: task.id }],
      ] as const)
        expect(await use(name, args)).toStartWith('Todoist is used only')
      expect(todoist.sent()).toEqual([])
      expect(asked).toEqual([])
    })

    test('projects the person did not choose stay out of reach, reading or writing', async () => {
      const mine = todoist.addTask(ana, { content: 'Casa' })
      const secret = todoist.addTask(ana, { content: 'Segredo', project_id: 'ana-work' })

      await allowed([...ALL])
      expect((await use('todoist_projects')).projects.map((each: any) => each.name)).toEqual([
        'Casa',
      ])
      const chosen = await use('todoist_tasks', { projectId: 'ana-casa' })

      expect(chosen.tasks.map((each: any) => each.title)).toEqual(['Casa'])
      // Not even an empty page: how it is cut would tell what the other projects hold.
      for (const query of [{}, { filter: 'Segredo' }])
        expect(await use('todoist_tasks', query)).toStartWith('todoist_project_needed')
      for (const [name, args] of [
        ['todoist_tasks', { projectId: 'ana-work' }],
        ['todoist_sections', { projectId: 'ana-work' }],
        ['todoist_task', { taskId: secret.id }],
        ['todoist_create_task', { title: 'x', projectId: 'ana-work' }],
        ['todoist_create_task', { title: 'x', parentTaskId: secret.id }],
        ['todoist_edit_task', { taskId: secret.id, title: 'x' }],
        ['todoist_complete_task', { taskId: secret.id }],
        ['todoist_delete_task', { taskId: secret.id }],
        ['todoist_move_task', { taskId: mine.id, projectId: 'ana-work' }],
        ['todoist_move_task', { taskId: secret.id, projectId: 'ana-casa' }],
      ] as const) {
        expect(await use(name, args)).toStartWith('todoist_project_not_allowed')
      }
      secret.checked = true
      expect(await use('todoist_reopen_task', { taskId: secret.id })).toStartWith(
        'todoist_project_not_allowed',
      )
      expect(todoist.sent()).toEqual([])
    })

    test('one exact project, 51 tasks and a fresh read grant for each page', async () => {
      const query = { projectId: 'ana-casa' }
      const child = { id: 'child', name: 'Casa', parent_id: query.projectId }

      ana.projects.push(child)
      await allowed(['read'], [query.projectId, child.id])
      todoist.addTask(ana, { content: 'Child', project_id: child.id })
      expect(await use('todoist_tasks', query)).toMatchObject({ tasks: [], nextCursor: null })
      for (let i = 0; i < 51; i++) todoist.addTask(ana, { content: String(i) })
      const first = await use('todoist_tasks', query)

      expect(first.tasks).toHaveLength(50)
      expect(first.nextCursor).toBe('50')
      const next = { ...query, cursor: first.nextCursor }

      expect(await use('todoist_tasks', next)).toMatchObject({
        tasks: [{ title: '50' }],
        nextCursor: null,
      })
      await setProjects(owner(), { allProjects: false, projectIds: [child.id] })
      expect(await use('todoist_tasks', next)).toStartWith('todoist_project_not_allowed')
      await setBot(owner(), BOT, ['edit'])
      expect(await use('todoist_tasks', { projectId: child.id })).toStartWith('todoist_not_allowed')
      expect(todoist.sent()).toEqual([])
    })

    test('checks the response scope and discards a page revoked in flight', async () => {
      const caller = { owner: owner(), botId: BOT }
      const query = { projectId: 'ana-casa' }

      await allowed(['read'], [query.projectId, 'ana-work'])
      todoist.addTask(ana, { content: 'Chosen' })
      todoist.addTask(ana, { content: 'Other', project_id: 'ana-work' })
      let revoke = false
      const fetch = async (url: string, init: RequestInit) => {
        const request = new URL(url)

        if (request.pathname.endsWith('/tasks')) {
          request.searchParams.delete('project_id')
          if (revoke) await setBot(owner(), BOT, [])
        }

        return todoist.fetch(request.href, init)
      }

      expect((await tasksFor(caller, query, { fetch })).tasks.map((task) => task.title)).toEqual([
        'Chosen',
      ])
      revoke = true
      await expect(tasksFor(caller, query, { fetch })).rejects.toMatchObject({
        code: 'todoist_not_allowed',
      })
    })

    test('unavailable, failed and reconnect are not empty results', async () => {
      const query = { projectId: 'ana-casa' }

      await allowed(['read'])
      todoist.fail('/api/v1/projects/ana-casa', 404)
      expect(await use('todoist_tasks', query)).toStartWith('todoist_project_missing')
      todoist.fail('/api/v1/tasks')
      expect(await use('todoist_tasks', query)).toStartWith('todoist_failed')
      todoist.fail(null)
      todoist.revokeAll()
      expect(await use('todoist_tasks', query)).toStartWith('todoist_reconnect')
      await connect(todoist, ana, 'bots')
      expect(await use('todoist_tasks', query)).toMatchObject({ tasks: [], nextCursor: null })
    })

    test('creates, edits, moves, completes and reopens', async () => {
      await allowed([...ALL])
      const { taskId } = await use('todoist_create_task', {
        title: 'Pagar conta',
        projectId: 'ana-casa',
        priority: 'p1',
        due: { text: 'tomorrow' },
      })
      const task = ana.tasks.get(taskId)!

      expect(task).toMatchObject({ content: 'Pagar conta', priority: 4, project_id: 'ana-casa' })
      const edited = await use('todoist_edit_task', { taskId, title: 'Pagar luz', due: null })

      expect(edited.before).toMatchObject({ title: 'Pagar conta', priority: 'p1' })
      expect(task).toMatchObject({ content: 'Pagar luz', due: null, priority: 4 })
      await use('todoist_move_task', { taskId, projectId: 'ana-casa', sectionId: 'ana-sec' })
      expect(task.section_id).toBe('ana-sec')
      await use('todoist_complete_task', { taskId })
      expect(task.checked).toBe(true)
      const window = { from: '2026-12-01T00:00:00Z', to: '2027-01-30T00:00:00Z' }

      expect((await use('todoist_completed', window)).tasks).toHaveLength(1)
      await use('todoist_reopen_task', { taskId })
      expect(task.checked).toBe(false)
    })

    test('a creation whose answer is lost is repeated without making two', async () => {
      await allowed(['create'])
      todoist.lose('/api/v1/sync', 1)
      await use('todoist_create_task', { title: 'Uma só', projectId: 'ana-casa' })
      expect([...ana.tasks.values()].filter((task) => task.content === 'Uma só')).toHaveLength(1)
      todoist.lose('/api/v1/sync', 2)
      expect(
        await use('todoist_create_task', { title: 'Outra', projectId: 'ana-casa' }),
      ).toStartWith('todoist_unconfirmed')
      expect([...ana.tasks.values()].filter((task) => task.content === 'Outra')).toHaveLength(1)
    })
  })

  describe('deleting', () => {
    test('a task goes only after a yes on its card', async () => {
      const task = todoist.addTask(ana, { content: 'Rascunho' })

      await allowed([...ALL])
      for (const outcome of ['rejected', 'unanswered'] as const) {
        onCard = () => Promise.resolve(outcome)
        expect(await use('todoist_delete_task', { taskId: task.id })).toStartWith(
          'todoist_not_approved',
        )
      }
      expect(ana.tasks.has(task.id)).toBe(true)
      onCard = () => Promise.resolve('approved')
      expect(await use('todoist_delete_task', { taskId: task.id })).toMatchObject({ deleted: true })
      expect(ana.tasks.has(task.id)).toBe(false)
      expect(asked).toEqual(Array(3).fill({ title: 'Rascunho', project: 'Casa', subtasks: 0 }))
    })

    test('an automation never deletes, and does not even ask', async () => {
      const task = todoist.addTask(ana, { content: 'Rascunho' })

      await allowed([...ALL])
      place = 'schedule'
      expect(await use('todoist_delete_task', { taskId: task.id })).toStartWith(
        'todoist_person_needed',
      )
      expect(await use('todoist_task', { taskId: task.id })).toMatchObject({
        task: { title: 'Rascunho' },
      })
      expect(asked).toEqual([])
      expect(ana.tasks.has(task.id)).toBe(true)
    })

    test('the card counts every open task that goes along, and a new one there needs a new yes', async () => {
      const task = todoist.addTask(ana, { content: 'Mudança' })
      const grandchild = todoist.addTask(ana, { content: 'Fita' })
      const child = todoist.addTask(ana, { content: 'Caixas', parent_id: task.id })

      grandchild.parent_id = child.id
      todoist.addTask(ana, { content: 'Outra coisa' })
      await allowed([...ALL])
      let late: string | undefined

      onCard = () => {
        late = todoist.addTask(ana, { content: 'Seguro', parent_id: child.id }).id

        return Promise.resolve('approved')
      }
      expect(await use('todoist_delete_task', { taskId: task.id })).toStartWith(
        'todoist_task_changed',
      )
      onCard = () => {
        ana.tasks.get(late!)!.project_id = 'ana-casa'
        ana.tasks.get(late!)!.parent_id = null

        return Promise.resolve('approved')
      }
      expect(await use('todoist_delete_task', { taskId: task.id })).toStartWith(
        'todoist_task_changed',
      )
      expect(todoist.sent()).toEqual([])
      onCard = () => Promise.resolve('approved')
      expect(await use('todoist_delete_task', { taskId: task.id })).toMatchObject({
        deleted: true,
        subtasks: 2,
      })
      expect(asked).toEqual(
        [2, 3, 2].map((subtasks) => ({ title: 'Mudança', project: 'Casa', subtasks })),
      )
    })

    test('the card says the task, its project and how many go along, in each language', () => {
      const target = { title: 'Pagar {project}', project: 'Casa', subtasks: 2 }

      expect(deleteLine('pt-BR', target)).toBe(
        'Excluir de vez a tarefa “Pagar {project}” do Todoist, com as subtarefas · Projeto: Casa · Subtarefas abertas: 2',
      )
      for (const language of SUPPORTED_LANGUAGES) {
        const line = deleteLine(language, target)

        expect(line).toContain('Pagar {project}')
        expect(line).toContain('Casa')
        expect(line).toContain('2')
      }
    })

    test('a yes does not cover a task that changed, or a permission taken away, meanwhile', async () => {
      const task = todoist.addTask(ana, { content: 'Rascunho' })

      await allowed([...ALL])
      onCard = () => {
        task.content = 'Contrato assinado'

        return Promise.resolve('approved')
      }
      expect(await use('todoist_delete_task', { taskId: task.id })).toStartWith(
        'todoist_task_changed',
      )
      onCard = async () => {
        await setBot(owner(), BOT, ['read'])

        return 'approved'
      }
      expect(await use('todoist_delete_task', { taskId: task.id })).toStartWith(
        'todoist_not_allowed',
      )
      expect(ana.tasks.has(task.id)).toBe(true)
    })
  })

  describe('the app’s routes', () => {
    const request = (
      vars: Record<string, unknown>,
      method: string,
      path: string,
      body?: object,
    ) => {
      const app = new Hono()

      app.onError(errorHandler)
      app.use('*', async (c, next) => {
        for (const [key, value] of Object.entries({ teamId, userId, ...vars }))
          c.set(key as never, value as never)
        await next()
      })
      app.route('/teams/t/todoist', createTodoistRoutes(deps()).team)

      return app.request(`/teams/t/todoist${path}`, {
        method,
        ...(body && {
          body: JSON.stringify(body),
          headers: { 'content-type': 'application/json' },
        }),
      })
    }

    test('a Bot’s own credentials cannot see or change the connection', async () => {
      await connect(todoist, ana, 'bots')
      for (const vars of [{}, { sessionId: 's', cliToken: {} }, { sessionId: 's', agentRun: {} }]) {
        expect((await request(vars, 'GET', '')).status).toBe(403)
        expect((await request(vars, 'PUT', `/bots/${BOT}`, { effects: ['delete'] })).status).toBe(
          403,
        )
      }
    })

    test('the person sees both uses, with no token in the answer', async () => {
      await connect(todoist, ana, 'bots')
      const state = await (await request({ sessionId: 's' }, 'GET', '')).json()

      expect(state).toMatchObject({
        version: 1,
        available: true,
        openTasks: true,
        bots: accountView((await connectionOf(owner(), 'bots'))!),
        sync: { available: true, account: null, link: null },
      })
      expect(JSON.stringify(state)).not.toMatch(/access\d|refresh\d|tdd_/u)
    })

    test('turned off, the list says so and nothing else answers', async () => {
      process.env.MEXERICA_TODOIST = 'false'
      expect(await (await request({ sessionId: 's' }, 'GET', '')).json()).toMatchObject({
        available: false,
        bots: null,
      })
      const start = { purpose: 'bots', initiator }

      expect((await request({ sessionId: 's' }, 'POST', '/start', start)).status).toBe(404)
    })
  })

  test('the tools and their handlers match', () => {
    const module = toolbox()

    expect(module.definitions.map((each) => (each as { name: string }).name)).toEqual(
      TODOIST_TOOL_NAMES,
    )
    expect(Object.keys(module.handlers(person))).toEqual(TODOIST_TOOL_NAMES)
    expect(TODOIST_TOOL_NAMES).toHaveLength(11)
  })
})
