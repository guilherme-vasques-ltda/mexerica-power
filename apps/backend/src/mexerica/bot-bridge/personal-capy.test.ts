import { expect, test } from 'bun:test'

import { AgentApiError } from './agent-clients'
import { operation } from './operations'
import { availableSelection, capyRead } from './personal-capy'

const captain = {
  id: 'jam_captain',
  name: 'Caju',
  projectId: 'project_fiction',
  status: 'idle',
  archived: false,
}
const front = { ...captain, id: 'jam_front', title: 'Catálogo' }
const revision = 'rev-fictitious'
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
  const selected = [captain.id]
  const initial = await capyRead({ kind: 'capy-captains' }, key, selected, api.get)
  expect(initial).toEqual({
    items: [],
    chosen: [{ id: captain.id, name: 'Caju', description: '', status: 'idle', selected: true }],
    cursor: '123:jam_cursor',
  })
  expect(
    await capyRead(
      { kind: 'capy-captains', revision, cursor: '123:jam_cursor' },
      key,
      selected,
      api.get,
    ),
  ).toMatchObject({ items: [{ id: captain.id, selected: true }], chosen: [], cursor: null })
})

test('only an archived or missing Captain frees a slot from the existing selection', async () => {
  const ids = [captain.id, 'jam_archived', 'jam_missing']
  const read = async (path: string) => {
    if (path.endsWith('/jam_missing')) throw new AgentApiError('rejected', 404)
    if (path.endsWith('/jam_archived')) return { ...captain, id: 'jam_archived', archived: true }
    return captain
  }
  expect(await availableSelection(ids, key, read)).toEqual([captain.id])
  await expect(
    availableSelection(ids, key, async () => {
      throw new AgentApiError('unavailable', 503)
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
    [captain.id],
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
    capyRead({ kind: 'capy-history', revision, captain: 'jam_other' }, key, [captain.id], api.get),
  ).rejects.toThrow()
  expect(api.paths).toHaveLength(3)
})

test('checks crew membership before reading a subagent page and refuses a mismatched response', async () => {
  const api = fake({
    '/captains/jam_captain': captain,
    '/captains/jam_captain/crew': {
      items: [front, { ...front, id: 'jam_archived', archived: true }],
    },
    '/threads/jam_front/subagents?limit=50&after=page%3A2': {
      items: [
        {
          id: 'jam_child',
          threadId: 'jam_front',
          subagentPath: '1.2',
          title: 'Revisão',
          status: 'done',
          archived: false,
        },
      ],
      cursor: null,
    },
    '/threads/jam_front/subagents?limit=50': {
      items: [
        {
          id: 'jam_child',
          threadId: 'jam_wrong',
          subagentPath: '1.2',
          title: 'Sigiloso',
          status: 'done',
          archived: false,
        },
      ],
      cursor: null,
    },
  })
  const op = { kind: 'capy-subagents', revision, captain: captain.id, thread: front.id } as const
  await expect(
    capyRead({ ...op, thread: 'jam_archived' }, key, [captain.id], api.get),
  ).rejects.toThrow()
  expect(await capyRead({ ...op, after: 'page:2' }, key, [captain.id], api.get)).toEqual({
    items: [{ id: 'jam_child', path: '1.2', title: 'Revisão', status: 'done' }],
    cursor: null,
  })
  await expect(capyRead(op, key, [captain.id], api.get)).rejects.toThrow()
})

test('strict owner contract does not accept custom routes, credentials, or an arbitrary thread write', () => {
  const op = { kind: 'capy-history', revision, captain: captain.id }
  expect(operation.safeParse(op).success).toBe(true)
  expect(operation.safeParse({ ...op, captain: '../spoof' }).success).toBe(false)
  expect(operation.safeParse({ ...op, key }).success).toBe(false)
  expect(operation.safeParse({ ...op, kind: 'capy-send', text: 'No' }).success).toBe(false)
})
