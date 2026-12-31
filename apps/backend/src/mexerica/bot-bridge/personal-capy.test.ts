import { expect, test } from 'bun:test'

import { AgentApiError } from './agent-clients'
import { operation } from './operations'
import { readPersonalCapy } from './personal-capy'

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
const capyRead = (
  op: Parameters<typeof readPersonalCapy>[0],
  value: string,
  get: NonNullable<Parameters<typeof readPersonalCapy>[2]>,
) => readPersonalCapy(op, async () => ({ open: () => value, revision }), get)
const target = { revision, captain: captain.id, projectId: captain.projectId }
const history = { kind: 'capy-history', ...target } as const
const page = {
  items: [{ id: 'id_fiction', source: 'assistant', text: 'Pronto' }],
  cursor: null,
  beforeCursor: null,
}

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
    connected: true,
    revision,
    items: [],
    chosen: [
      {
        id: captain.id,
        name: 'Caju',
        description: '',
        status: 'idle',
        projectId: captain.projectId,
      },
    ],
    cursor: '123:jam_cursor',
  })
  expect(
    await capyRead({ kind: 'capy-captains', revision, cursor: '123:jam_cursor' }, key, api.get),
  ).toMatchObject({
    items: [{ id: captain.id, projectId: captain.projectId }],
    chosen: [],
    cursor: null,
  })
})

test('only an emoji face leaves the server, in the list and in the conversation', async () => {
  const avatar = {
    kind: 'emoji',
    value: '🍊',
    background: '#2255aa',
    image: 'https://x.test/a.png',
  }
  const faces = [
    [avatar, { emoji: '🍊', background: '#2255aa' }],
    [{ ...avatar, background: 'url(https://x.test/a.png)' }, { emoji: '🍊' }],
    [{ kind: 'preset', value: 'preset_fiction', background: '#2255aa' }, undefined],
    [{ ...avatar, value: 'x'.repeat(17) }, undefined],
    [{ kind: 'emoji' }, undefined],
    [null, undefined],
  ]

  for (const [sent, shown] of faces) {
    const api = fake({
      '/captains?limit=100': { items: [{ ...captain, avatar: sent }], cursor: null },
      '/threads/jam_captain': captain,
      '/captains/jam_captain': { ...captain, avatar: sent },
      '/threads/jam_captain/messages?limit=40&before=7ZZZZZZZZZZZZZZZZZZZZZZZZZ': page,
    })
    const list = await capyRead({ kind: 'capy-captains', revision }, key, api.get)
    const read = await capyRead(history, key, api.get)

    expect((list as { items: { face?: unknown }[] }).items[0]!.face).toEqual(shown)
    expect((read as { captain: { face?: unknown } }).captain.face).toEqual(shown)
    expect(JSON.stringify([list, read])).not.toContain('x.test')
  }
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
    authorName: 'Do not expose the author',
  }
  const other = `capy_${'x'.repeat(43)}`
  const api = fake({
    '/captains/jam_captain': captain,
    '/threads/jam_captain': captain,
    '/threads/jam_captain/messages?limit=40&before=7ZZZZZZZZZZZZZZZZZZZZZZZZZ': {
      items: [
        { ...row, source: 'user', sender: { id: 'jam_peer' } },
        { ...row, source: 'tool', id: 'tool' },
        row,
        row,
        { ...row, id: '0010000000001', source: 'assistant', text: `Pronto. ${key} abc${other}!` },
      ],
      cursor: '0010000000001',
      beforeCursor: '0010000000000',
    },
  })
  const result = await capyRead(history, key, api.get)

  expect(result).toMatchObject({
    cursor: '0010000000001',
    beforeCursor: '0010000000000',
  })
  expect('items' in result && result.items).toEqual([
    { id: '0010000000000', source: 'user', text: 'Pode revisar?' },
    {
      id: '0010000000001',
      source: 'assistant',
      text: 'Pronto. [segredo removido] abc[segredo removido]!',
    },
  ])
  await expect(capyRead({ ...history, captain: 'jam_other' }, key, api.get)).rejects.toThrow()
  expect(api.paths).toHaveLength(5)
})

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

for (const change of ['moved', 'archived', 'referenced another thread', 'revoked'] as const) {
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
          if (change === 'archived') return { ...captain, archived: true }
          if (change === 'referenced another thread') return { ...captain, id: 'jam_other' }

          return { ...captain, projectId: 'project_other' }
        },
      ),
    ).rejects.toThrow()
  })
}

test('reads private or unlabelled transcripts only when Capy authorizes the project and Captain pair', async () => {
  for (const visibility of ['private', undefined]) {
    const api = fake({
      '/threads/jam_captain': { ...captain, visibility },
      '/captains/jam_captain': captain,
      '/threads/jam_captain/messages?limit=40&before=0010000000001': page,
    })

    expect(await capyRead({ ...history, before: '0010000000001' }, key, api.get)).toMatchObject(
      page,
    )
    const prior = api.paths.length

    await expect(capyRead({ ...history, projectId: 'other' }, key, api.get)).rejects.toThrow()
    expect(api.paths.slice(prior)).toEqual(['/threads/jam_captain', '/captains/jam_captain'])
  }
})

test('if the initial end cursor is unsupported, follow the provider cursors, including empty pages', async () => {
  const requested: string[] = []
  const result = await capyRead(history, key, async (path) => {
    if (!path.includes('/messages?')) return captain
    requested.push(path)
    if (path.includes('before=')) throw new AgentApiError('rejected', 400)
    if (path.includes('after=')) return page

    return { items: [], cursor: '0010000000001', beforeCursor: null }
  })

  expect(requested).toHaveLength(3)
  expect(requested.at(-1)).toEndWith('after=0010000000001')
  expect(result).toMatchObject({ items: page.items, cursor: null })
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
    '/threads/jam_captain/messages?limit=40&before=7ZZZZZZZZZZZZZZZZZZZZZZZZZ',
    '/threads/jam_captain',
    '/captains/jam_captain',
    'snapshot',
  ])
})

test('strict owner contract does not accept custom routes, credentials, or an arbitrary thread write', () => {
  const op = history

  expect(operation.safeParse(op).success).toBe(true)
  expect(operation.safeParse({ ...op, captain: '../spoof' }).success).toBe(false)
  expect(operation.safeParse({ ...op, key }).success).toBe(false)
  for (const kind of ['capy-send', 'capy-select', 'capy-subagents'])
    expect(operation.safeParse({ ...op, kind }).success).toBe(false)
  expect(
    operation.safeParse({ kind: 'capy-captains', revision, pinned: Array(11).fill(captain.id) })
      .success,
  ).toBe(false)
})

test('queues only the intended Captain message after checking the live scope and checks again before exposing the receipt', async () => {
  const calls: string[] = []
  const sendOp = {
    kind: 'capy-send' as const,
    ...target,
    text: 'Pergunta',
    clientKey: crypto.randomUUID(),
  }
  const receipt = { id: '0010000000000', deduped: true }
  const get = async (path: string) => {
    calls.push(path)

    return captain
  }
  const send = async (path: string, sentKey: string, text: string, clientKey: string) => {
    calls.push(path)
    expect([sentKey, text, clientKey]).toEqual([key, sendOp.text, sendOp.clientKey])

    return { ...receipt, echoed: key }
  }
  const auth = async () => {
    calls.push('snapshot')

    return { open: () => key, revision }
  }

  expect(operation.safeParse(sendOp).success).toBe(true)
  expect(await readPersonalCapy(sendOp, auth, get, send)).toEqual(receipt)
  expect(calls).toEqual([
    'snapshot',
    '/threads/jam_captain',
    '/captains/jam_captain',
    'snapshot',
    '/threads/jam_captain/message',
    '/threads/jam_captain',
    '/captains/jam_captain',
    'snapshot',
  ])
  calls.length = 0
  await expect(
    readPersonalCapy({ ...sendOp, text: `abc${key}` }, auth, get, send),
  ).rejects.toThrow()
  expect(calls).toEqual(['snapshot'])

  for (const changedAt of [2, 3]) {
    let snapshots = 0

    calls.length = 0
    await expect(
      readPersonalCapy(sendOp, async () => (++snapshots === changedAt ? null : auth()), get, send),
    ).rejects.toThrow()
    expect(calls.includes('/threads/jam_captain/message')).toBe(changedAt === 3)
  }
})

test('checks crew membership and project before and after subagents, using bounded printable ASCII cursors', async () => {
  const front = { ...captain, id: 'jam_front', title: 'Frente', captain: { jamId: captain.id } }
  const op = { kind: 'capy-subagents', ...target, thread: front.id, after: 'R1' } as const
  const child = {
    ...front,
    id: 'sub_1',
    threadId: front.id,
    subagentPath: '1.2',
    status: 'done',
  }

  for (const after of ['R1', '~'.repeat(200)])
    expect(operation.safeParse({ ...op, after }).success).toBe(true)
  for (const after of ['', 'A'.repeat(201), 'R1\nR2', 'á'])
    expect(operation.safeParse({ ...op, after }).success).toBe(false)

  const fixture = {
    '/captains/jam_captain': captain,
    '/threads/jam_captain': captain,
    '/captains/jam_captain/crew': { items: [front] },
    '/threads/jam_front': front,
    '/threads/jam_front/subagents?limit=50&after=R1': { items: [child], cursor: 'R2' },
  }

  expect(await capyRead({ kind: 'capy-crew', ...target }, key, fake(fixture).get)).toEqual({
    items: [{ id: front.id, title: 'Frente', status: 'idle' }],
    more: false,
  })
  expect(await capyRead(op, key, fake(fixture).get)).toEqual({
    items: [{ id: child.id, path: '1.2', title: 'Frente', status: 'done' }],
    cursor: 'R2',
  })
  let pages = 0

  await expect(
    capyRead(op, key, async (path: string) => {
      if (path.endsWith('/crew') && ++pages === 2) return { items: [] }

      return fake(fixture).get(path, key)
    }),
  ).rejects.toThrow()
  for (const invalid of [{ threadId: 'jam_other' }, { projectId: null }]) {
    await expect(
      capyRead(
        op,
        key,
        fake({
          ...fixture,
          '/threads/jam_front/subagents?limit=50&after=R1': {
            items: [{ ...child, ...invalid }],
            cursor: 'R2',
          },
        }).get,
      ),
    ).rejects.toThrow()
  }
})

test('a history message carries the sender key only for the person and only in the issued shape', async () => {
  const clientKey = crypto.randomUUID()
  const row = { source: 'user', text: 'Pergunta' }
  const result = await capyRead(history, key, async (path) =>
    path.includes('/messages?')
      ? {
          ...page,
          items: [
            { ...row, id: '0010000000000', clientKey },
            { ...row, id: '0010000000001', clientKey: 'not-a-key' },
            { ...row, id: '0010000000002', clientKey: 7 },
            { ...row, id: '0010000000003', source: 'assistant', clientKey },
            { ...row, id: '0010000000004' },
          ],
        }
      : captain,
  )
  const items = ('items' in result && result.items) || []

  expect(items).toHaveLength(5)
  expect(items.map((item) => (item as { clientKey?: string }).clientKey)).toEqual([
    clientKey,
    undefined,
    undefined,
    undefined,
    undefined,
  ])
})

test('one read keeps the sender key on the person’s message and the files on the Captain’s', async () => {
  const clientKey = crypto.randomUUID()
  const file = { fileId: 'file_fiction', name: 'colheita.pdf', sizeBytes: 12 }
  const attachments = [{ file: { ...file, mediaType: 'application/pdf' } }]
  const result = await capyRead({ ...history, files: true }, key, async (path) =>
    path.includes('/messages?')
      ? {
          ...page,
          items: [
            { id: '0010000000000', source: 'user', text: 'Segue', clientKey, attachments },
            { id: '0010000000001', source: 'assistant', text: '', clientKey, attachments },
          ],
        }
      : captain,
  )

  const items: unknown = 'items' in result && result.items

  expect(items).toEqual([
    { id: '0010000000000', source: 'user', text: 'Segue', clientKey },
    {
      id: '0010000000001',
      source: 'assistant',
      text: '',
      files: [{ id: 'file_fiction', name: 'colheita.pdf', size: 12, type: 'application/pdf' }],
    },
  ])
})
