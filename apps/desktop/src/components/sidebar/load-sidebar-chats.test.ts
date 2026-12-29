import assert from 'node:assert/strict'
import test from 'node:test'

import { loadSidebarChats } from './load-sidebar-chats.ts'
import { nestItems } from './nest-items.ts'

import type { AgentConversation } from '../../api/agent-types.ts'

const chat = (id: number) => ({ sessionId: String(id) }) as AgentConversation

test('sidebar loads all pages, preserves order and deduplicates overlapping pages', async () => {
  const cursors: (string | undefined)[] = []
  const rows = await loadSidebarChats(
    async (options) => {
      if (options.kind === 'channel' || options.scope === 'shared')
        return { conversations: [], nextCursor: null, hasMore: false }
      cursors.push(options.cursor)

      return options.cursor
        ? { conversations: [chat(99), chat(100), chat(101)], nextCursor: null, hasMore: false }
        : {
            conversations: Array.from({ length: 100 }, (_, i) => chat(i)),
            nextCursor: 'next',
            hasMore: true,
          }
    },
    () => true,
  )

  assert.equal(rows?.length, 102)
  assert.equal(rows?.at(-1)?.sessionId, '101')
  assert.deepEqual(cursors, [undefined, 'next'])
})
test('team switches discard the old result before requesting more pages', async () => {
  const cursors: (string | undefined)[] = []
  const rows = await loadSidebarChats(
    async (options) => {
      cursors.push(options.cursor)

      return { conversations: [chat(1)], nextCursor: 'next', hasMore: true }
    },
    () => false,
  )

  assert.equal(rows, null)
  // Each listing's first page was already asked for; no second page follows.
  assert.deepEqual(cursors, [undefined, undefined, undefined, undefined])
})
test('the four listings ask for their first page at once', async () => {
  const answers: (() => void)[] = []
  const rows = loadSidebarChats(
    (options) =>
      new Promise((resolve) => {
        const id = `${options.scope}:${options.kind ?? ''}`

        answers.push(() =>
          resolve({
            conversations: [{ sessionId: id } as AgentConversation],
            nextCursor: null,
            hasMore: false,
          }),
        )
      }),
    () => true,
  )

  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(answers.length, 4)
  // The last answer to arrive does not change the order of the rows.
  for (const answer of answers.toReversed()) answer()
  assert.deepEqual(
    (await rows)?.map((row) => row.sessionId),
    ['mine:', 'shared:', 'mine:channel', 'shared:channel'],
  )
})
test('a repeated cursor fails instead of looping forever or silently truncating the list', async () => {
  await assert.rejects(
    loadSidebarChats(
      async () => ({ conversations: [], nextCursor: 'same', hasMore: true }),
      () => true,
    ),
    /Repeated conversation cursor/,
  )
})

test('refresh moves an older active conversation above a newer idle one', async () => {
  const older = { ...chat(1), createdAt: '2026-10-01T00:00:00Z' }
  const newer = { ...chat(2), createdAt: '2026-10-02T00:00:00Z' }
  let active = false
  const readPage: Parameters<typeof loadSidebarChats>[0] = async (options) => {
    if (options.kind === 'channel' || options.scope === 'shared')
      return { conversations: [], nextCursor: null, hasMore: false }
    assert.equal(options.sort, 'activity')
    assert.equal(options.scope, 'mine')
    assert.equal(options.archived, 'exclude')
    const ordered = active ? [older, newer] : [newer, older]

    return {
      conversations: [ordered[options.cursor ? 1 : 0]!],
      nextCursor: options.cursor ? null : 'next',
      hasMore: !options.cursor,
    }
  }
  const initial = await loadSidebarChats(readPage, () => true)

  assert.deepEqual(
    initial?.map((row) => row.sessionId),
    ['2', '1'],
  )
  active = true
  const refreshed = await loadSidebarChats(readPage, () => true)

  assert.deepEqual(
    refreshed?.map((row) => row.sessionId),
    ['1', '2'],
  )
})

test('channels come from their own listing, every page of it', async () => {
  const asked: string[] = []
  const rows = await loadSidebarChats(
    async (options) => {
      asked.push(`${options.scope}:${options.kind ?? ''}:${options.cursor ?? ''}`)
      if (options.kind !== 'channel')
        return { conversations: [chat(1)], nextCursor: null, hasMore: false }

      return options.cursor
        ? {
            conversations: [{ sessionId: 'c2', kind: 'channel' }] as AgentConversation[],
            nextCursor: null,
            hasMore: false,
          }
        : {
            conversations: [{ sessionId: 'c1', kind: 'channel' }] as AgentConversation[],
            nextCursor: 'more',
            hasMore: true,
          }
    },
    () => true,
  )

  assert.deepEqual(
    rows?.map((row) => row.sessionId),
    ['1', 'c1', 'c2'],
  )
  // The listings load side by side, so only which pages were read matters, each once.
  assert.deepEqual(
    asked.toSorted(),
    [
      'mine::',
      'shared::',
      'mine:channel:',
      'mine:channel:more',
      'shared:channel:',
      'shared:channel:more',
    ].toSorted(),
  )
})

const at = (id: string, lastActiveAt: string, extra: Partial<AgentConversation> = {}) =>
  ({ sessionId: id, lastActiveAt, ...extra }) as AgentConversation
const page = (conversations: AgentConversation[]) => ({
  conversations,
  nextCursor: null,
  hasMore: false,
})

test("shared agents and channels sit among the viewer's own, by recent activity", async () => {
  const rows = await loadSidebarChats(
    async (options) => {
      if (options.kind === 'channel')
        return page(
          options.scope === 'mine' ? [at('c1', '2026-11-03T12:00:00Z', { kind: 'channel' })] : [],
        )
      if (options.scope === 'shared') return page([at('shared', '2026-11-02T00:00:00Z')])

      return page([at('newest', '2026-11-03T00:00:00Z'), at('oldest', '2026-11-01T00:00:00Z')])
    },
    () => true,
  )

  assert.deepEqual(
    rows?.map((row) => row.sessionId),
    ['c1', 'newest', 'shared', 'oldest'],
  )
})

test('a sub-agent shared with the viewer nests under its shared parent', async () => {
  const rows = await loadSidebarChats(
    async (options) => {
      if (options.kind === 'channel' || options.scope === 'mine') return page([])

      return page([
        at('child', '2026-11-03T00:00:00Z', { parentSessionId: 'parent' }),
        at('parent', '2026-11-02T00:00:00Z'),
      ])
    },
    () => true,
  )
  const nested = nestItems(
    (rows ?? []).map((row) => ({
      key: `agent-session:${row.sessionId}`,
      ...(row.parentSessionId ? { parentKey: `agent-session:${row.parentSessionId}` } : {}),
    })),
  )

  assert.deepEqual(
    nested.map(({ item, depth }) => [item.key, depth]),
    [
      ['agent-session:parent', 0],
      ['agent-session:child', 1],
    ],
  )
})

const dated = (id: number, time: string) =>
  ({ ...chat(id), lastActiveAt: time }) as AgentConversation

test('a poll with listed rows reads only each first page and keeps rows from later pages', async () => {
  const page1 = Array.from({ length: 100 }, (_, i) =>
    dated(i, `2026-11-22T10:${String(59 - (i % 60)).padStart(2, '0')}:00Z`),
  ).toSorted((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))
  const later = dated(500, '2026-11-01T00:00:00Z')
  const gone = dated(600, '2026-11-22T11:00:00Z')
  const requests: (string | undefined)[] = []
  const readPage: Parameters<typeof loadSidebarChats>[0] = async (options) => {
    requests.push(options.cursor)
    if (options.kind === 'channel' || options.scope === 'shared')
      return { conversations: [], nextCursor: null, hasMore: false }

    return options.cursor
      ? { conversations: [later], nextCursor: null, hasMore: false }
      : { conversations: page1, nextCursor: 'next', hasMore: true }
  }

  const full = await loadSidebarChats(readPage, () => true)

  assert.equal(requests.length, 5)
  assert.ok(full?.some((row) => row.sessionId === '500'))

  requests.length = 0
  const polled = await loadSidebarChats(readPage, () => true, [...(full ?? []), gone])

  assert.deepEqual(requests, [undefined, undefined, undefined, undefined])
  assert.ok(
    polled?.some((row) => row.sessionId === '500'),
    'a later page is kept',
  )
  assert.ok(
    !polled?.some((row) => row.sessionId === '600'),
    'a row newer than the first page is gone',
  )
  assert.equal(polled?.length, full?.length)
})

test('a poll of listings that fit on one page drops every row they no longer list', async () => {
  const polled = await loadSidebarChats(
    async (options) => ({
      conversations: options.kind || options.scope === 'shared' ? [] : [chat(1)],
      nextCursor: null,
      hasMore: false,
    }),
    () => true,
    [chat(1), chat(2)],
  )

  assert.deepEqual(
    polled?.map((row) => row.sessionId),
    ['1'],
  )
})

test('a poll lists the Tasks above a row even when they sit on a page it does not read', async () => {
  const page1 = Array.from({ length: 100 }, (_, i) => dated(i, '2026-11-22T10:00:00Z'))
  // Restored with their thread, they keep their old activity: a later page the poll skips.
  const root = dated(700, '2026-11-01T00:00:00Z')
  const child = { ...dated(701, '2026-11-01T00:00:00Z'), parentSessionId: '700' }
  const grandchild = { ...dated(702, '2026-11-22T11:00:00Z'), parentSessionId: '701' }
  const polled = await loadSidebarChats(
    async (options) =>
      options.kind || options.scope === 'shared'
        ? { conversations: [], nextCursor: null, hasMore: false }
        : {
            conversations: [grandchild, ...page1],
            parents: [child, root],
            nextCursor: 'next',
            hasMore: true,
          },
    () => true,
    page1,
  )
  const nested = nestItems(
    (polled ?? []).map((row) => ({
      key: row.sessionId,
      ...(row.parentSessionId ? { parentKey: row.parentSessionId } : {}),
    })),
  )

  assert.deepEqual(
    nested
      .filter(({ item }) => Number(item.key) >= 700)
      .map(({ item, depth }) => [item.key, depth]),
    [
      ['700', 0],
      ['701', 1],
      ['702', 2],
    ],
  )
})

test('whatever order the pages arrive in, the rows are those of one listing after another', async () => {
  let seed = 1
  // A fixed sequence, so a failure repeats.
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647

    return seed % below
  }
  // Few ids and times: the listings overlap and many rows tie. The title tells the copies apart.
  const rowsOf = (listing: string) =>
    Array.from({ length: random(8) }, (_, i) =>
      at(String(random(12)), `2026-11-0${1 + random(5)}T00:00:00Z`, { title: `${listing}#${i}` }),
    )
  const order = ['mine:', 'shared:', 'mine:channel', 'shared:channel']

  for (let round = 0; round < 200; round++) {
    const listings = new Map(order.map((listing) => [listing, rowsOf(listing)]))
    const read =
      (turns: () => number): Parameters<typeof loadSidebarChats>[0] =>
      async (options) => {
        const rows = listings.get(`${options.scope}:${options.kind ?? ''}`)!
        const from = Number(options.cursor ?? 0)
        const more = from + 3 < rows.length

        for (let turn = turns(); turn > 0; turn--)
          await new Promise((resolve) => setImmediate(resolve))

        return {
          conversations: rows.slice(from, from + 3),
          nextCursor: more ? String(from + 3) : null,
          hasMore: more,
        }
      }
    // One listing after another: the first copy of a row wins, then newest first.
    const serial = [...listings.values()]
      .flat()
      .filter((row, i, all) => all.findIndex((other) => other.sessionId === row.sessionId) === i)
      .toSorted((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt))
    const listed = rowsOf('listed')

    assert.deepEqual(
      await loadSidebarChats(
        read(() => random(4)),
        () => true,
      ),
      serial,
    )
    // A poll of the first pages keeps the same rows too.
    assert.deepEqual(
      await loadSidebarChats(
        read(() => random(4)),
        () => true,
        listed,
      ),
      await loadSidebarChats(
        read(() => 0),
        () => true,
        listed,
      ),
    )
  }
})

test('the newest rows come before the later pages, which only add rows after them', async () => {
  let seed = 7
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647

    return seed % below
  }

  for (let round = 0; round < 200; round++) {
    const all = new Map(
      ['mine:', 'shared:', 'mine:channel', 'shared:channel'].map((listing, index) => [
        listing,
        Array.from({ length: random(9) }, (_, i) =>
          at(
            `${listing}${String(i)}`,
            new Date(Date.UTC(2026, 10, 1) + random(1e6) * 1000).toISOString(),
            index > 1 ? { kind: 'channel' } : {},
          ),
        ).toSorted((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt)),
      ]),
    )
    let newest: string[] | undefined
    let later = 0
    const rows = await loadSidebarChats(
      async (options) => {
        const from = Number(options.cursor ?? 0)
        const listing = all.get(`${options.scope}:${options.kind ?? ''}`)!

        if (from) later++

        return {
          conversations: listing.slice(from, from + 3),
          nextCursor: from + 3 < listing.length ? String(from + 3) : null,
          hasMore: from + 3 < listing.length,
        }
      },
      () => true,
      undefined,
      (found) => {
        assert.equal(newest, undefined, 'told once')
        newest = found.map((row) => row.sessionId)
      },
    )

    // Nothing to say early where one page holds each listing.
    assert.equal(Boolean(newest), later > 0)
    for (const kind of ['channel', undefined]) {
      const whole = rows!.filter((row) => row.kind === kind).map((row) => row.sessionId)
      const early = newest?.filter((id) => whole.includes(id)) ?? []

      assert.deepEqual(early, whole.slice(0, early.length))
    }
  }
})

test('a poll, a listing no longer current and a first page that fails tell no newest rows', async () => {
  let told = 0
  const tell = () => {
    told++
  }
  const more = async () => ({ conversations: [chat(1)], nextCursor: 'next', hasMore: true })

  await loadSidebarChats(more, () => true, [chat(1)], tell)
  await loadSidebarChats(more, () => false, undefined, tell)
  await assert.rejects(
    loadSidebarChats(
      async (options) => (options.scope === 'shared' ? Promise.reject(new Error('cut')) : more()),
      () => true,
      undefined,
      tell,
    ),
  )
  assert.equal(told, 0)
})
