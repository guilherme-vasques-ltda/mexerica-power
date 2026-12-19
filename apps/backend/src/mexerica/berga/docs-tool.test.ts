import { beforeEach, expect, test } from 'bun:test'

import {
  BUNDLED_DOCS,
  clearDocsSiteCache,
  MEXERICA_DOCS_ORIGIN,
  MEXERICA_DOCS_TOOL,
  resolveSiteUrl,
} from './docs-tool'

const actor = { locale: 'pt-BR' }

beforeEach(() => {
  clearDocsSiteCache()
})

test('lists bundled docs and reads any valid bundled topic with live server flags', async () => {
  const list = await MEXERICA_DOCS_TOOL.read({ actor }, {})

  expect(list.source).toBe('bundled')
  expect(list.bundledDocs).toEqual(BUNDLED_DOCS)
  expect(list.serverFlags).toBeDefined()

  const sky = await MEXERICA_DOCS_TOOL.read({ actor }, { doc: 'skyberga' })

  expect(sky.source).toBe('bundled')
  expect(sky.content).toContain('# Skyberga')
  expect(typeof sky.serverFlags.skyberga).toBe('boolean')

  await expect(MEXERICA_DOCS_TOOL.read({ actor }, { doc: '../secrets' })).rejects.toThrow(
    'Unknown doc',
  )
})

test('resolveSiteUrl strictly allows only pt-br/ and en/ paths under docs.mexerica.app', () => {
  expect(resolveSiteUrl(true, undefined, 'pt-BR')).toBe(`${MEXERICA_DOCS_ORIGIN}/llms.txt`)
  expect(resolveSiteUrl(true, undefined, 'en')).toBe(`${MEXERICA_DOCS_ORIGIN}/_llms/en.txt`)
  expect(resolveSiteUrl(false, 'pt-br/bots/berga', 'pt-BR')).toBe(
    `${MEXERICA_DOCS_ORIGIN}/pt-br/bots/berga.md`,
  )
  expect(resolveSiteUrl(false, '/en/hosting/self-host.md', 'en')).toBe(
    `${MEXERICA_DOCS_ORIGIN}/en/hosting/self-host.md`,
  )

  for (const bad of [
    'https://evil.example/pt-br/a',
    'pt-br/../etc/passwd',
    'pt-br/bots/berga?token=1',
    'pt-br/bots/berga#frag',
    'admin/secret',
  ]) {
    expect(() => resolveSiteUrl(false, bad, 'pt-BR')).toThrow('valid docs.mexerica.app path')
  }
})

test('fetches live docs.mexerica.app with caching, blocks off-origin redirects, and falls back offline', async () => {
  let calls = 0
  const okFetch = (() => {
    calls += 1

    return Promise.resolve(new Response('# Berga Online Doc', { status: 200 }))
  }) as unknown as typeof fetch

  const first = await MEXERICA_DOCS_TOOL.read({ actor }, { sitePath: 'pt-br/bots/berga' }, okFetch)
  const second = await MEXERICA_DOCS_TOOL.read({ actor }, { sitePath: 'pt-br/bots/berga' }, okFetch)

  expect(first.source).toBe('docs.mexerica.app')
  expect(first.content).toBe('# Berga Online Doc')
  expect(second.content).toBe('# Berga Online Doc')
  expect(calls).toBe(1)

  clearDocsSiteCache()
  const evilRedirect = (() =>
    Promise.resolve(
      new Response(null, {
        status: 302,
        headers: { location: 'https://169.254.169.254/latest/meta-data' },
      }),
    )) as unknown as typeof fetch

  const blocked = await MEXERICA_DOCS_TOOL.read(
    { actor },
    { sitePath: 'pt-br/bots/berga' },
    evilRedirect,
  )

  expect(blocked.source).toBe('fallback')
  expect(blocked.offline).toBe(true)

  const offlineFetch = (() => Promise.reject(new Error('network down'))) as unknown as typeof fetch

  const offline = await MEXERICA_DOCS_TOOL.read({ actor }, { siteIndex: true }, offlineFetch)

  expect(offline.source).toBe('fallback')
  expect(offline.bundledDocs).toEqual(BUNDLED_DOCS)
})
