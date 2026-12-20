import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ProjectOperation, ProjectResponse } from '../../projects/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

const team = 'team-a'
const projectId = '00000000-0000-4000-8000-000000000001'
const row = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  projectId,
  folder: '',
  kind: 'plan',
  title: 'Plano aprovado',
  status: 'todo',
  link: null,
  source: { by: 'person', userId: 'ana' },
  revision: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  canManage: true,
}
let mentionsOn = true
let canSee = true
const asked: string[] = []

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: ProjectOperation): Promise<ProjectResponse> => {
      asked.push(op.kind)
      if (op.kind === 'capabilities')
        return {
          ok: true,
          value: {
            projects: 1,
            deliverables: 1,
            ...(mentionsOn ? { deliverableMentions: 1 } : {}),
          },
        }
      if (!canSee) return { ok: false, status: 404, message: 'Project not found' }

      return { ok: true, value: { items: [row] } }
    },
  },
})

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'ana' }) }))
mock.module('../../../components/sidebar/agentSessions', () => ({
  agentSessionsQuery: (teamId: string) => ({
    queryKey: ['chats', teamId],
    queryFn: async () => [
      { sessionId: 'in-project', mexericaProjectId: projectId },
      { sessionId: 'loose' },
    ],
  }),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { useMentionDeliverables } = await import('./useMentionDeliverables')

async function offered(sessionId: string): Promise<string[]> {
  let seen: string[] = []
  const Probe = () => {
    seen = useMentionDeliverables(team, sessionId).map((item) => item.title)

    return null
  }
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(createElement(Probe)))
  for (let attempt = 0; attempt < 40; attempt += 1)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  await act(async () => root.unmount())

  return seen
}

afterEach(() => {
  queryClient.clear()
  mentionsOn = true
  canSee = true
  asked.length = 0
})

test("a conversation inside a project offers that project's deliverables", async () => {
  assert.deepEqual(await offered('in-project'), ['Plano aprovado'])
})

test('a conversation outside any project offers none and reads no list', async () => {
  assert.deepEqual(await offered('loose'), [])
  assert.ok(!asked.includes('deliverables'))
})

test('an older server, without the capability, offers none and reads no list', async () => {
  mentionsOn = false
  assert.deepEqual(await offered('in-project'), [])
  assert.deepEqual(asked, ['capabilities'])
})

test('someone who cannot see the project is offered nothing', async () => {
  canSee = false
  assert.deepEqual(await offered('in-project'), [])
})
