import { expect, test } from 'bun:test'

import { AgentApiError } from './agent-clients'
import { operation } from './operations'
import { capyRead, readPersonalCapy } from './personal-capy'

const captain = {
  id: 'jam_captain',
  name: 'Caju',
  projectId: 'project_fiction',
  status: 'idle',
  archived: false,
  visibility: 'org',
}
const revision = 'a'.repeat(64)
const key = 'fictitious-key-not-for-authentication'

function fake(objects: Record<string, unknown>) {
  const paths: string[] = []

  return {
    paths,
    get: async (path: string, received: string) => {
      expect(received).toBe(key)
      expect(path in objects).toBe(true)
      paths.push(path)

      return objects[path]
    },
  }
}

test('lists visible Captains using the public cursor and keeps selected ones visible across pages', async () => {
  const api = fake({
    '/captains?limit=100': {
      items: [{ ...captain, id: 'jam_archived', archived: true }],
      cursor: '123:jam_cursor',
    },
    '/captains/jam_captain': captain,
    '/captains?limit=100&cursor=123%3Ajam_cursor': { items: [captain], cursor: null },
  })
  const initial = await capyRead(
    { kind: 'capy-captains', revision, pinned: [captain.id] },
    key,
    api.get,
  )

  expect(initial).toEqual({
    items: [],
    chosen: [{ id: captain.id, name: 'Caju', description: '', status: 'idle', history: true }],
    cursor: '123:jam_cursor',
  })
  expect(
    await capyRead({ kind: 'capy-captains', revision, cursor: '123:jam_cursor' }, key, api.get),
  ).toMatchObject({ items: [{ id: captain.id, history: true }], chosen: [], cursor: null })
})

test('archived and missing Captains are omitted, and a failed lookup never returns stale pins', async () => {
  const ids = [captain.id, 'jam_archived', 'jam_missing']
  const read = async (path: string) => {
    if (path.startsWith('/captains?')) return { items: [], cursor: null }
    if (path.endsWith('/jam_missing')) throw new AgentApiError('rejected', 404)
    if (path.endsWith('/jam_archived')) return { ...captain, id: 'jam_archived', archived: true }

    return captain
  }
  const op = { kind: 'capy-captains', revision, pinned: ids } as const

  expect(await capyRead(op, key, read)).toMatchObject({ chosen: [{ id: captain.id }] })
  await expect(
    capyRead(op, key, async (path) => {
      if (path.endsWith('/jam_archived')) throw new AgentApiError('unavailable', 503)

      return read(path)
    }),
  ).rejects.toThrow('Agent API unavailable')
})

test('reads the original Captain transcript only, filters tool and peer events and removes duplicate IDs', async () => {
  const row = {
    source: 'user',
    id: '0010000000000',
    text: 'Pode revisar?',
    createdAt: '2026-01-01',
  }
  const api = fake({
    '/captains/jam_captain': captain,
    '/threads/jam_captain': captain,
    '/threads/jam_captain/messages?limit=40': {
      items: [
        { ...row, source: 'user', sender: { id: 'jam_peer' } },
        { ...row, source: 'tool', id: 'tool' },
        row,
        row,
        { ...row, id: '0010000000001', source: 'assistant', text: `Pronto. ${key}` },
      ],
      cursor: '0010000000001',
    },
  })
  const result = await capyRead(
    { kind: 'capy-history', revision, captain: captain.id },
    key,
    api.get,
  )

  expect(result).toMatchObject({
    cursor: '0010000000001',
    items: [
      { source: 'user', text: 'Pode revisar?' },
      { source: 'assistant', text: 'Pronto. [segredo removido]' },
    ],
  })
  await expect(
    capyRead({ kind: 'capy-history', revision, captain: 'jam_other' }, key, api.get),
  ).rejects.toThrow()
  expect(api.paths).toHaveLength(5)
})

const history = { kind: 'capy-history', revision, captain: captain.id } as const
const page = { items: [{ id: 'id_fiction', source: 'assistant', text: 'Pronto' }], cursor: null }

function deferred() {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })

  return { release, wait }
}

for (const invalidation of ['session', 'membership', 'connection'] as const) {
  test(`drops an in-flight transcript when local ${invalidation} changes`, async () => {
    const entered = deferred()
    const resume = deferred()
    let valid = true
    const read = readPersonalCapy(
      history,
      async () => {
        if (!valid && invalidation !== 'connection') throw new Error('Scope changed')

        return { open: () => key, revision: valid ? revision : 'b'.repeat(64) }
      },
      async (path) => {
        if (!path.includes('/messages?')) return captain
        entered.release()
        await resume.wait

        return page
      },
    )

    await entered.wait
    valid = false
    resume.release()
    await expect(read).rejects.toThrow()
  })
}

for (const change of [
  'private',
  'moved',
  'archived',
  'referenced another thread',
  'revoked',
] as const) {
  test(`does not return text if the original target becomes ${change} during a read`, async () => {
    let before = true

    await expect(
      readPersonalCapy(
        history,
        async () => ({ open: () => key, revision }),
        async (path) => {
          if (path.includes('/messages?')) {
            before = false

            return page
          }
          if (before) return captain
          if (change === 'revoked') throw new AgentApiError('unauthorized', 403)
          if (change === 'private') return { ...captain, visibility: 'private' }
          if (change === 'archived') return { ...captain, archived: true }
          if (change === 'referenced another thread') return { ...captain, id: 'jam_other' }

          return { ...captain, projectId: 'project_other' }
        },
      ),
    ).rejects.toThrow()
  })
}

test('requires proven organization visibility before fetching the transcript', async () => {
  for (const visibility of ['private', undefined]) {
    const api = fake({
      '/threads/jam_captain': { ...captain, visibility },
      '/captains/jam_captain': captain,
    })

    await expect(capyRead(history, key, api.get)).rejects.toThrow()
    expect(api.paths).toEqual(['/threads/jam_captain', '/captains/jam_captain'])
  }
})

test('uses a fresh scope check after the verified target, with no selection write', async () => {
  const calls: string[] = []
  const result = await readPersonalCapy(
    history,
    async () => {
      calls.push('snapshot')

      return { open: () => key, revision }
    },
    async (path) => {
      calls.push(path)

      return path.includes('/messages?') ? page : captain
    },
  )

  expect(result).toMatchObject({ items: [{ text: 'Pronto' }] })
  expect(calls).toEqual([
    'snapshot',
    '/threads/jam_captain',
    '/captains/jam_captain',
    '/threads/jam_captain/messages?limit=40',
    '/threads/jam_captain',
    '/captains/jam_captain',
    'snapshot',
  ])
})

test('strict owner contract does not accept custom routes, credentials, or an arbitrary thread write', () => {
  const op = { kind: 'capy-history', revision, captain: captain.id }

  expect(operation.safeParse(op).success).toBe(true)
  expect(operation.safeParse({ ...op, captain: '../spoof' }).success).toBe(false)
  expect(operation.safeParse({ ...op, key }).success).toBe(false)
  for (const kind of ['capy-send', 'capy-select', 'capy-crew', 'capy-subagents'])
    expect(operation.safeParse({ ...op, kind }).success).toBe(false)
  expect(
    operation.safeParse({ kind: 'capy-captains', revision, pinned: Array(11).fill(captain.id) })
      .success,
  ).toBe(false)
})
