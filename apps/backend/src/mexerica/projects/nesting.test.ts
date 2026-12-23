import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { bindSessionResource } from '@/lib/agent/session-resources'
import { setAgentThreadParent } from '@/lib/agent/thread-bridge'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { inDelegatedTask } from '@/mexerica/command-guard/delegated'

import type * as dbActual from '@/lib/db'

type Doc = Record<string, unknown>

const team = new ObjectId().toHexString()
let docs: Doc[] = []
let beforeUnset = async () => {}

const match = (filter: Doc) =>
  docs.find((doc) =>
    Object.entries(filter).every(([key, value]) => {
      if (key === '$or') return true
      if (value && typeof value === 'object' && '$exists' in value)
        return Object.hasOwn(doc, key) === value.$exists

      return doc[key] === value
    }),
  )
const collection = {
  findOne: async (filter: Doc) => match(filter) ?? null,
  find: () => ({ toArray: async () => [] }),
  updateOne: async (filter: Doc, update: { $set?: Doc; $unset?: Doc }) => {
    const doc = match(filter)

    if (!doc) return { matchedCount: 0 }
    if (update.$unset) await beforeUnset()
    Object.assign(doc, update.$set)
    for (const key of Object.keys(update.$unset ?? {})) delete doc[key]

    return { matchedCount: 1 }
  },
}

let holder: unknown
const locks = {
  createIndex: async () => 'until',
  updateOne: async (_filter: Doc, { $set }: { $set: Doc }) => {
    if (holder && holder !== $set.owner) throw Object.assign(new Error('held'), { code: 11000 })
    holder = $set.owner

    return { matchedCount: 1 }
  },
  deleteOne: async () => {
    holder = undefined
  },
}

useDb({
  db: (() => ({
    collection: (name: string) => (name.endsWith('_locks') ? locks : collection),
  })) as unknown as typeof dbActual.db,
})
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })

let caller: Doc = {}

useAuthMiddleware({
  requireAuth: async (c, next) => {
    for (const [key, value] of Object.entries({ userId: 'ana', ...caller }))
      c.set(key as never, value as never)
    await next()
  },
})

const row = (sessionId: string, over: Doc = {}): Doc => ({
  _id: new ObjectId(),
  sessionId,
  userId: 'ana',
  teamId: team,
  ...over,
})
const actor = { userId: 'ana', teamId: team, sessionId: 'task', locale: 'en' }
const parentOf = (sessionId: string) => match({ sessionId })?.parentSessionId

beforeEach(() => {
  docs = [
    row('bot', { mexericaProjectId: 'p1' }),
    row('lead', { parentSessionId: 'bot' }),
    row('task', { parentSessionId: 'bot', metadata: { source: 'agent.thread' } }),
    row('placed', { parentSessionId: 'bot', mexericaProjectId: 'p1' }),
    row('other-project', { mexericaProjectId: 'p2' }),
    row('loose'),
    row('loose-lead'),
    {
      _id: 'p1',
      teamId: team,
      createdBy: 'ana',
      visibility: 'team',
      memberIds: [],
      repos: [{ fullName: 'acme/app', branch: 'main' }],
    },
  ]
})

describe('nesting a thread', () => {
  test('moves within its project', async () => {
    await setAgentThreadParent(actor, 'task', 'lead')
    expect(parentOf('task')).toBe('lead')
    await setAgentThreadParent(actor, 'task', 'bot')
    expect(parentOf('task')).toBe('bot')
  })

  test.each([[null], ['loose'], ['other-project']])('stays in it: %p', async (parent) => {
    await expect(setAgentThreadParent(actor, 'task', parent)).rejects.toMatchObject({
      code: 'thread_leaves_project',
    })
    expect(parentOf('task')).toBe('bot')
  })

  test('a thread with a project of its own, or with none, moves freely', async () => {
    await setAgentThreadParent(actor, 'placed', null)
    expect(parentOf('placed')).toBeUndefined()
    await setAgentThreadParent(actor, 'loose', 'loose-lead')
    await setAgentThreadParent(actor, 'loose', null)
    await setAgentThreadParent(actor, 'loose', 'bot')
    expect(parentOf('loose')).toBe('bot')
  })

  test('moves made at the same time are checked one after the other', async () => {
    let release = () => {}
    const others = new Promise<void>((resolve) => {
      release = resolve
    })

    beforeUnset = () => Promise.race([others, Bun.sleep(100)])
    const freed = setAgentThreadParent(actor, 'loose', null)

    await Bun.sleep(10)
    await Promise.allSettled([
      setAgentThreadParent(actor, 'loose', 'bot').then(() =>
        setAgentThreadParent(actor, 'task', 'loose'),
      ),
    ])
    release()
    await freed
    beforeUnset = async () => {}
    expect(parentOf('task')).toBe('loose')
    expect(parentOf('loose')).toBe('bot')
  })

  test('the route answers an agent the same way, and a person as before', async () => {
    const { agent } = await import('@/routes/agent/router')

    await import('@/routes/agent/routes-conversations-mutations')
    const nest = (vars: Doc) => {
      const app = new Hono()

      caller = vars
      app.route('/', agent as never)
      app.onError((error, c) => c.json({ code: (error as { code?: string }).code }, 500))

      return app.request(`/conversations/task/parent?teamId=${team}`, { method: 'DELETE' })
    }

    for (const vars of [{ agentRun: { sessionId: 'task' } }, { cliToken: { kind: 'agent' } }])
      expect(await (await nest(vars)).json()).toEqual({ code: 'thread_leaves_project' })
    expect(parentOf('task')).toBe('bot')
    expect((await nest({})).status).toBe(200)
    expect(parentOf('task')).toBeUndefined()
  })
})

test('a delegated Task is one wherever it is nested', async () => {
  expect(await inDelegatedTask('task')).toBe(true)
  delete match({ sessionId: 'task' })?.parentSessionId
  expect(await inDelegatedTask('task')).toBe(true)
  expect(await inDelegatedTask('lead')).toBe(false)
  expect(await inDelegatedTask('loose')).toBe(false)
})

test('a project thread links pull requests of the project repositories', async () => {
  const link = (repository: string) =>
    bindSessionResource(actor, { provider: 'github', installationId: 1, repository, number: 1 })

  await expect(link('acme/other')).rejects.toMatchObject({ code: 'github_repo_outside_project' })
  await expect(link('acme/app')).rejects.toMatchObject({ code: 'credential_not_selected' })
})
