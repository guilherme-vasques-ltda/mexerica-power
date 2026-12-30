import assert from 'node:assert/strict'
import { test } from 'node:test'

import { newestFile, pageExpired, runPages } from '../../../shared/mexerica/pages.ts'

import { matchingPages, matchingPrivatePages } from './page-search.ts'

import type { ListedPage } from '../../../shared/mexerica/pages.ts'

const SERVER = 'https://app.example/api'
const origin = { teamId: 't1', botId: 'b1', artifactId: 'painel' }
const answering = (answer: unknown) => async () => answer

test('a server that does not publish pages says so, and any other failure is a failure', async () => {
  const failing = (status: number) => async () => {
    throw Object.assign(new Error('no'), { status })
  }

  assert.equal(await runPages(failing(404), SERVER, { kind: 'publication', ...origin }), null)
  await assert.rejects(runPages(failing(503), SERVER, { kind: 'publication', ...origin }))
})

test('a publication names the page of the Bot and only what the person confirmed', async () => {
  const seen: unknown[] = []
  const request = async (...args: unknown[]) => seen.push(args)
  const input = { version: 2, html: '<h1>Oi</h1>', requestId: 'r1' }

  await runPages(request, SERVER, { kind: 'publish', ...origin, ...input })
  assert.deepEqual(seen, [
    [
      'POST',
      '/agent/mexerica-pages/bots/b1/prototypes/painel?teamId=t1',
      { ...input, replaces: undefined },
    ],
  ])
})

test('only an address of the pages service and this server’s own opener are taken', async () => {
  const page = (url: string) => answering({ used: 1, limit: 10, page: { url } })
  const publication = { kind: 'publication', ...origin } as const

  assert.ok(await runPages(page('https://painel-1.mexerica.page/'), SERVER, publication))
  await assert.rejects(runPages(page('https://painel-1.example.com/'), SERVER, publication))
  const open = (url: string) =>
    runPages(answering({ url }), SERVER, { kind: 'open', id: 'p1', slug: 'painel-1' })
  const link = `${SERVER}/mexerica-pages/open#painel-1.abc-def`

  assert.equal(await open(link), link)
  await assert.rejects(open('https://other.example/mexerica-pages/open#painel-1.abc'))
  await assert.rejects(open(`${SERVER}/other#painel-1.abc`))
})

test('the newest file comes from the server, and an older one never passes the one online for it', async () => {
  const newest = async (shows: number | null, latestFileId?: string) => {
    const url = 'https://painel-1.mexerica.page/'
    const from = { ...origin, latest: 2, fileId: 'online', ...(latestFileId && { latestFileId }) }
    const answer = { used: 1, limit: 10, renewsAt: '', pages: [{ url, shows, origin: from }] }
    const { pages } = await runPages(answering(answer), SERVER, { kind: 'list' })

    return newestFile(pages[0]!)
  }

  assert.equal(await newest(1, 'newest'), 'newest')
  assert.equal(await newest(null, 'newest'), 'newest')
  assert.equal(await newest(1), null)
  assert.equal(await newest(null), null)
  assert.equal(await newest(2), 'online')
})

test('My pages is found by name or address, accents aside, and by who opens it', () => {
  const page = (title: string, slug: string, visibility: ListedPage['visibility']) =>
    ({ title, slug, visibility }) as ListedPage
  const pages = [
    page('Decisões do mês', 'decisoes-1a', 'link'),
    page('Orçamento', 'x-2b', 'private'),
  ]
  const found = (query: string, access: ListedPage['visibility'] | 'all' = 'all') =>
    matchingPages(pages, query, access).map(({ slug }) => slug)

  assert.deepEqual(found(''), ['decisoes-1a', 'x-2b'])
  assert.deepEqual(found('mes decisoes'), ['decisoes-1a'])
  assert.deepEqual(found('X-2B'), ['x-2b'])
  assert.deepEqual(found('', 'private'), ['x-2b'])
  assert.deepEqual(found('decisoes', 'private'), [])
})

test('the list drops an address that is not of the pages service', async () => {
  const pages = [{ url: 'https://a-1.mexerica.page/' }, { url: 'https://a-1.example.com/' }]
  const list = await runPages(answering({ used: 1, limit: 10, renewsAt: '', pages }), SERVER, {
    kind: 'list',
  })

  assert.deepEqual(list.pages, [pages[0]])
  await assert.rejects(runPages(answering({ stats: {}, pages }), SERVER, { kind: 'list' }))
})

test('renewal uses the displayed deadline; full deletion needs the capability and explicit flag', async () => {
  const expiresAt = 1_830_000_000
  const page = { url: 'https://a-1.mexerica.page/', expiresAt }
  const list = await runPages(
    answering({ used: 1, limit: 10, erasesDrive: true, pages: [page] }),
    SERVER,
    { kind: 'list' },
  )
  const seen: unknown[] = []
  const request = async (...args: unknown[]) => seen.push(args)

  assert.equal(list.erasesDrive, true)
  assert.equal(pageExpired(list.pages[0]!, expiresAt * 1000 - 1), false)
  assert.equal(pageExpired(list.pages[0]!, expiresAt * 1000), true)
  await runPages(request, SERVER, { kind: 'renew', id: 'p1', version: 2, expiresAt })
  await runPages(request, SERVER, { kind: 'delete', id: 'p1', version: 2, purge: true })
  assert.deepEqual(seen, [
    ['PATCH', '/agent/mexerica-pages/p1', { version: 2, renew: expiresAt }],
    ['DELETE', '/agent/mexerica-pages/p1?version=2&purge=1'],
  ])
})

test('an older server never gets a Drive purge flag without the explicit capability', async () => {
  const endpoint = '/agent/mexerica-pages/p1?version=2'
  const seen: unknown[] = []
  const request = async (...args: unknown[]) => seen.push(args)

  for (const erasesDrive of [undefined, false, 'true']) {
    const list = await runPages(answering({ used: 1, limit: 10, pages: [], erasesDrive }), SERVER, {
      kind: 'list',
    })

    assert.equal(list.erasesDrive, undefined)
    await runPages(request, SERVER, {
      kind: 'delete',
      id: 'p1',
      version: 2,
      ...(list.erasesDrive ? { purge: true } : {}),
    })
  }
  assert.deepEqual(
    seen,
    Array.from({ length: 3 }, () => ['DELETE', endpoint]),
  )
})

test('search finds private pages by title and Agent together, without matching an id', () => {
  const first = {
    ...origin,
    title: 'Orçamento anual',
    agentName: 'Operações',
    createdAt: '2026-12-01T00:00:00.000Z',
    version: 3,
    fileId: 'file123',
    sha256: 'revision',
    canComment: true,
  }
  const second = { ...first, artifactId: 'outra', agentName: 'Vendas' }
  const found = matchingPrivatePages([first, second], 'OPERACOES orçamento')

  assert.deepEqual(found, [first])
  assert.deepEqual(matchingPrivatePages([first], 'painel'), [])
  assert.deepEqual(matchingPrivatePages([first], '  '), [first])
})

test('private pages stay in the requested team and drop all public or signed addresses', async () => {
  const page = {
    ...origin,
    agentName: 'Agent',
    title: 'Painel',
    version: 4,
    fileId: 'file123',
    sha256: 'abc',
    createdAt: '2026-12-01T00:00:00.000Z',
    canComment: true,
  }
  const after = '2026-12-01T00:00:00.000Z:id'
  const seen: string[] = []
  const list = await runPages(
    async (_method, path) => {
      seen.push(path)

      return {
        pages: [
          { ...page, url: 'https://test.mexerica.page' },
          { ...page, teamId: 't2' },
        ],
        next: after,
      }
    },
    SERVER,
    { kind: 'library', teamId: 't1', after },
  )

  assert.deepEqual(list, { pages: [page], next: after })
  assert.deepEqual(seen, [
    '/agent/mexerica-storage/prototypes?teamId=t1&after=2026-12-01T00%3A00%3A00.000Z%3Aid',
  ])
})
