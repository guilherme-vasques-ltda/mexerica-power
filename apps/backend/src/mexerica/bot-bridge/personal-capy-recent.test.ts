import { expect, test } from 'bun:test'

import { AgentApiError } from './agent-clients'
import { readPersonalCapy } from './personal-capy'

const revision = 'a'.repeat(64)
const key = 'fictitious-key-not-for-authentication'
const captain = {
  id: 'jam_captain',
  name: 'Caju',
  projectId: 'project_fiction',
  status: 'idle',
  archived: false,
}
const history = {
  kind: 'capy-history',
  revision,
  captain: captain.id,
  projectId: captain.projectId,
} as const
const authorize = async () => ({ open: () => key, revision })
const thread = '/threads/jam_captain'
const root = '/captains/jam_captain'
const messages = `${thread}/messages?limit=40&before=7ZZZZZZZZZZZZZZZZZZZZZZZZZ`
const id = (index: number) => String(index).padStart(13, '0')
const page = (count: number, older = false) => ({
  items: Array.from({ length: count }, (_, index) => ({
    id: id(index),
    source: 'assistant',
    text: `Line ${index}`,
  })),
  cursor: null,
  beforeCursor: older ? id(0) : null,
})

type Reply = (path: string, nth: number) => unknown

function provider(reply: Reply = (path) => (path === messages ? page(1) : captain)) {
  const paths: string[] = []
  const get = async (path: string) => {
    paths.push(path)

    return reply(path, paths.filter((seen) => seen === path).length)
  }

  return { paths, read: () => readPersonalCapy(history, authorize, get) }
}

function gate() {
  let open!: () => void
  const passed = new Promise<void>((resolve) => {
    open = resolve
  })

  return { open, passed }
}

const settled = () => new Promise((resolve) => setImmediate(resolve))
// A read still waiting after this long would wait for the hung one.
const answered = (read: Promise<unknown>) =>
  Promise.race([
    read.then(
      () => 'answered',
      (error: unknown) => error,
    ),
    Bun.sleep(200).then(() => 'hung'),
  ])
const failed = (status: number) =>
  new AgentApiError(status === 403 ? 'unauthorized' : 'unavailable', status)

for (const [name, sent, older] of [
  ['short', 12, false],
  ['long', 40, true],
] as const)
  test(`a ${name} history takes five calls and returns its last page`, async () => {
    const api = provider((path) => (path === messages ? page(sent, older) : captain))
    const result = await api.read()

    expect('items' in result && result.items).toHaveLength(sent)
    expect(result).toMatchObject({ beforeCursor: older ? id(0) : null })
    expect(api.paths).toEqual([thread, root, messages, thread, root])
  })

test('each check asks for thread and Captain together, and messages wait for both', async () => {
  const gates = [gate(), gate(), gate(), gate()]
  let checks = 0
  const api = provider((path) => {
    if (path === messages) return page(1)
    const held = gates[checks++]!

    return held.passed.then(() => captain)
  })
  const result = api.read()

  await settled()
  expect(api.paths).toEqual([thread, root])
  gates[1]!.open()
  await settled()
  expect(api.paths).toEqual([thread, root])
  gates[0]!.open()
  await settled()
  expect(api.paths).toEqual([thread, root, messages, thread, root])
  gates[2]!.open()
  gates[3]!.open()
  expect(await result).toMatchObject({ items: [{ text: 'Line 0' }] })
})

for (const first of ['thread', 'captain'] as const)
  for (const check of [1, 2])
    test(`on check ${check} the thread's failure wins even when the ${first} fails first`, async () => {
      const order = { thread: gate(), captain: gate() }
      const api = provider((path, nth) => {
        if (path === messages) return page(1)
        if (nth !== check) return captain
        const [side, status] =
          path === thread ? (['thread', 403] as const) : (['captain', 429] as const)

        return order[side].passed.then(() => {
          throw failed(status)
        })
      })
      const result = api.read().then(
        () => 'answered',
        (error: unknown) => error,
      )

      await settled()
      order[first].open()
      await settled()
      order[first === 'thread' ? 'captain' : 'thread'].open()
      expect(await result).toMatchObject({ details: { reason: 'no_access' } })
      expect(api.paths.filter((path) => path === messages)).toHaveLength(check - 1)
    })

for (const check of [1, 2])
  test(`on check ${check} a refused thread answers while the Captain read hangs`, async () => {
    const api = provider((path, nth) => {
      if (path === messages) return page(1)
      if (nth !== check) return captain
      if (path === thread) throw failed(403)

      return new Promise(() => {})
    })

    expect(await answered(api.read())).toMatchObject({ details: { reason: 'no_access' } })
    expect(api.paths.filter((path) => path === messages)).toHaveLength(check - 1)
  })

for (const check of [1, 2])
  test(`a send answers a thread refused on check ${check} while the Captain read hangs`, async () => {
    const asked: string[] = []
    const sent: string[] = []
    const get = async (path: string) => {
      asked.push(path)
      if (asked.filter((seen) => seen === path).length !== check) return captain
      if (path === thread) throw failed(403)

      return new Promise(() => {})
    }
    const send = async (path: string) => {
      sent.push(path)

      return { id: id(1), deduped: false }
    }
    const op = {
      ...history,
      kind: 'capy-send' as const,
      text: 'Hello',
      clientKey: crypto.randomUUID(),
    }

    expect(await answered(readPersonalCapy(op, authorize, get, send))).toMatchObject({
      details: { reason: 'no_access' },
    })
    expect(sent).toHaveLength(check - 1)
  })

test('a failure of the Captain read alone keeps its own classification', async () => {
  const api = provider((path) => {
    if (path === root) throw failed(429)

    return captain
  })

  await expect(api.read()).rejects.toMatchObject({ status: 429 })
  expect(api.paths).toEqual([thread, root])
})

for (const [where, path, nth, asked] of [
  ['the first thread check', thread, 1, 0],
  ['the first Captain check', root, 1, 0],
  ['the messages read', messages, 1, 1],
  ['the second thread check', thread, 2, 1],
  ['the second Captain check', root, 2, 1],
] as const)
  for (const status of [403, 429])
    test(`a ${status} on ${where} returns no text`, async () => {
      const api = provider((asking, seen) => {
        if (asking === path && seen === nth) throw failed(status)

        return asking === messages ? page(1) : captain
      })

      await expect(api.read()).rejects.toMatchObject(
        status === 429 ? { status } : { details: { reason: 'no_access' } },
      )
      expect(api.paths.filter((seen) => seen === messages)).toHaveLength(asked)
    })

test('an account replaced during the messages read drops the answer', async () => {
  let current = revision

  await expect(
    readPersonalCapy(
      history,
      async () => ({ open: () => key, revision: current }),
      async (path) => {
        if (path !== messages) return captain
        current = 'b'.repeat(64)

        return page(1)
      },
    ),
  ).rejects.toMatchObject({ details: { reason: 'connection_changed' } })
})

test('an empty page is an empty conversation, still checked twice', async () => {
  const api = provider((path) => (path === messages ? page(0) : captain))

  expect(await api.read()).toMatchObject({ items: [], cursor: null, beforeCursor: null })
  expect(api.paths).toHaveLength(5)
})

test('a cursor handed back again ends the walk from the start', async () => {
  const api = provider((path) => {
    if (!path.includes('/messages?')) return captain
    if (path.includes('before=')) throw new AgentApiError('rejected', 400)

    return { ...page(2), cursor: id(1) }
  })
  const result = await api.read()

  expect('items' in result && result.items).toHaveLength(2)
  expect(api.paths.filter((path) => path.includes('/messages?'))).toEqual([
    messages,
    `${thread}/messages?limit=40`,
    `${thread}/messages?limit=40&after=${id(1)}`,
  ])
})

test('two windows reading at once each make and check their own calls', async () => {
  const api = provider()
  const [one, two] = await Promise.all([api.read(), api.read()])

  expect(one).toEqual(two)
  for (const path of [thread, root]) expect(api.paths.filter((p) => p === path)).toHaveLength(4)
  expect(api.paths.filter((path) => path === messages)).toHaveLength(2)
})
