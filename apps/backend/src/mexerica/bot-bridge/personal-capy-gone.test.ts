import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { AgentApiError } from './agent-clients'
import { readPersonalCapy } from './personal-capy'
import { runCapyLinks } from './personal-capy-links'
import { bridgeError } from './personal-capy-reason'

const revision = 'a'.repeat(64)
const captain = {
  id: 'jam_captain',
  name: 'Caju',
  projectId: 'project_fiction',
  status: 'idle',
  archived: false,
}
const front = { ...captain, id: 'jam_front', title: 'Estoque', captain: { jamId: captain.id } }
const target = { revision, captain: captain.id, projectId: captain.projectId }
const job = { kind: 'capy-subagents', ...target, thread: front.id } as const
const connection = async () => ({ open: () => 'fictitious-key', revision })
const subagentsPath = '/threads/jam_front/subagents?limit=50'

async function reason(run: () => Promise<unknown>) {
  const app = new Hono()

  app.onError(bridgeError)
  app.post('/', async (c) => c.json((await run()) as object))
  const response = await app.request('/', { method: 'POST' })
  const { error } = (await response.json()) as {
    error: { code: string; details?: { reason: string } }
  }

  return { status: response.status, code: error.code, reason: error.details?.reason }
}

function provider(changes: Record<string, unknown> = {}) {
  const objects: Record<string, unknown> = {
    '/threads/jam_captain': captain,
    '/captains/jam_captain': captain,
    '/captains/jam_captain/crew': { items: [front] },
    '/threads/jam_front': front,
    [subagentsPath]: { items: [], cursor: null },
    ...changes,
  }

  return async (path: string) => {
    if (objects[path] === undefined) throw new AgentApiError('rejected', 404)

    return objects[path]
  }
}

const lost = { status: 409, code: 'agent_unauthorized' }
const read = (changes: Record<string, unknown>) =>
  reason(() => readPersonalCapy(job, connection, provider(changes)))

test('a closed, moved or mismatched job never says the Captain is gone', async () => {
  for (const changes of [
    { '/captains/jam_captain/crew': { items: [] } },
    { '/captains/jam_captain/crew': undefined },
    { '/threads/jam_front': undefined },
    { '/threads/jam_front': { ...front, archived: true } },
    { [subagentsPath]: undefined },
    {
      [subagentsPath]: {
        items: [
          {
            id: 'sub',
            threadId: 'jam_other',
            projectId: captain.projectId,
            subagentPath: '1',
            status: 'idle',
            title: null,
            archived: false,
          },
        ],
        cursor: null,
      },
    },
  ])
    expect(await read(changes)).toEqual({ ...lost, reason: undefined })
})

test('a 404 while the Captain itself is read is captain_gone', async () => {
  for (const path of ['/threads/jam_captain', '/captains/jam_captain'])
    expect(await read({ [path]: undefined })).toEqual({ ...lost, reason: 'captain_gone' })
})

test('the list and a project link never say the Captain is gone, a Captain link does', async () => {
  expect(
    await reason(() =>
      readPersonalCapy({ kind: 'capy-captains', revision }, connection, provider()),
    ),
  ).toEqual({ ...lost, reason: undefined })
  const link = (source: 'captain' | 'project') =>
    reason(() =>
      runCapyLinks(
        {
          kind: 'capy-link',
          revision,
          source,
          sourceId: 'jam_missing',
          mexericaProject: '11111111-1111-4111-8111-111111111111',
        },
        async () => ({
          ...(await connection()),
          links: [],
          visible: new Set(['11111111-1111-4111-8111-111111111111']),
          save: async () => true,
        }),
        provider(),
      ),
    )

  expect(await link('project')).toEqual({ ...lost, reason: undefined })
  expect(await link('captain')).toEqual({ ...lost, reason: 'captain_gone' })
})

test('a key saved under another encryption key asks for a new one, same code and status', async () => {
  const unreadable = async () => ({
    revision,
    open: (): string => {
      throw new AppError(422, 'credential_key_mismatch', 'sealed with another key')
    },
  })

  expect(
    await reason(() => readPersonalCapy({ kind: 'capy-captains', revision }, unreadable)),
  ).toEqual({ status: 422, code: 'credential_key_mismatch', reason: 'key_refused' })
})
