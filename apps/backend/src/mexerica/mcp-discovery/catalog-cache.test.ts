import { expect, test } from 'bun:test'

import { createCatalogCache } from './catalog-cache'

const audience = {
  teamId: 'fixture-team',
  sessionId: 'fixture-chat',
  actorId: 'fixture-actor',
  turnId: 'fixture-turn',
  executionId: 'fixture-run',
}
const server = {
  id: 'fixture-library',
  revision: 'version-a',
  selected: true,
  overflow: true,
  tools: [{ server: 'Library', tool: 'lookup', description: 'Find a book', args: ['query'] }],
}
const live = () => Promise.resolve(new Map([[server.id, server.revision]]))

test('catalog contains only selected overflow, isolated by team, conversation, actor and execution', async () => {
  const catalog = createCatalogCache()

  catalog.put(audience, [
    server,
    { ...server, id: 'not-overflow', overflow: false },
    { ...server, id: 'not-selected', selected: false },
  ])
  for (const key of ['teamId', 'sessionId', 'actorId', 'turnId', 'executionId'] as const) {
    expect(
      await catalog.read({ ...audience, [key]: `${audience[key]}-other` }, () =>
        Promise.reject(new Error('must not touch the source for another audience')),
      ),
    ).toEqual([])
  }
  expect(
    await catalog.read(audience, () =>
      Promise.resolve(
        new Map([
          [server.id, server.revision],
          ['not-overflow', server.revision],
          ['not-selected', server.revision],
        ]),
      ),
    ),
  ).toEqual(server.tools)
})

test('does not expose entries whose selection, credential or revision changed within the TTL', async () => {
  const catalog = createCatalogCache()

  catalog.put(audience, [server])
  expect(await catalog.read(audience, live)).toHaveLength(1)
  expect(await catalog.read(audience, () => Promise.resolve(new Map()))).toEqual([])
  expect(
    await catalog.read(audience, () => Promise.resolve(new Map([[server.id, 'version-b']]))),
  ).toEqual([])
})

test('does not serve stale results if the entry expires or is replaced during authorization', async () => {
  let now = 0
  const catalog = createCatalogCache(() => now)

  catalog.put(audience, [server])
  expect(
    await catalog.read(audience, () => {
      now = 60_001

      return live()
    }),
  ).toEqual([])
  catalog.put(audience, [server])
  expect(
    await catalog.read(audience, () => {
      catalog.put(audience, [{ ...server, revision: 'version-b' }])

      return live()
    }),
  ).toEqual([])
})

test('copies only approved metadata without leaking provider fields or mutable references', async () => {
  const catalog = createCatalogCache()
  const tool = { ...server.tools[0]!, args: ['query'], credential: 'fixture-private-value' }

  catalog.put(audience, [{ ...server, tools: [tool] }])
  tool.args.push('changed')
  const first = await catalog.read(audience, live)

  expect(first).toEqual(server.tools)
  first[0]?.args.push('changed-by-reader')
  expect(await catalog.read(audience, live)).toEqual(server.tools)
})
