import assert from 'node:assert/strict'
import { test } from 'node:test'

import { runPages } from '../../../shared/mexerica/pages.ts'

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
