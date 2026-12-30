import { beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'

import {
  BUNDLED_DOCS,
  clearDocsSiteCache,
  liveServerFlags,
  MEXERICA_DOCS_ORIGIN,
  MEXERICA_DOCS_TOOL,
  resolveSiteUrl,
} from './docs-tool'

const actor = { locale: 'pt-BR' }

beforeEach(() => {
  clearDocsSiteCache()
})

test('lists bundled docs and reads any valid bundled topic (with or without .md) with live server flags', async () => {
  const list = await MEXERICA_DOCS_TOOL.read({ actor }, { doc: 'list' })

  expect(list.source).toBe('bundled')
  expect(list.bundledDocs).toEqual(BUNDLED_DOCS)
  expect(list.serverFlags).toBeDefined()

  const sky = await MEXERICA_DOCS_TOOL.read({ actor }, { doc: 'skyberga.md' })

  expect(sky.source).toBe('bundled')
  expect(sky.doc).toBe('skyberga')
  expect(sky.content).toContain('Skyberga')

  await expect(MEXERICA_DOCS_TOOL.read({ actor }, { doc: '../secret' })).rejects.toThrow(
    'Unknown doc',
  )
})

test('live server flags reach the model under product labels, never internal names', () => {
  const flags = liveServerFlags()

  for (const [label, enabled] of Object.entries(flags)) {
    expect(label).not.toMatch(
      /composio|engine|runtime|harness|gateway|byos|mexerica[A-Z_]|nuphos/iu,
    )
    expect(typeof enabled).toBe('boolean')
  }
  expect(flags['Mexerica Plugins']).toBe(config.byos.mexericaComposioCatalog)
  expect(flags['AI built into Desktop']).toBe(config.mexericaEngineEnabled)
  expect(flags['Mexerica AI']).toBe(config.mexericaAiGateway.enabled)
  expect(flags.Workflows).toBe(config.mexericaWorkflows)
  expect(flags['Workflows: repair a stopped automation']).toBe(
    config.mexericaWorkflows && config.mexericaWorkflowRepairs,
  )
  expect(flags['Messages kept while offline']).toBe(config.mexericaOfflineSend)
})

test('resolveSiteUrl handles full docs.mexerica.app URLs, locale index routing, and strictly rejects invalid paths', () => {
  expect(resolveSiteUrl(true, undefined, 'pt-BR')).toBe(`${MEXERICA_DOCS_ORIGIN}/llms.txt`)
  expect(resolveSiteUrl(true, undefined, 'en-US')).toBe(`${MEXERICA_DOCS_ORIGIN}/_llms/en.txt`)
  expect(resolveSiteUrl(true, undefined, 'es-ES')).toBe(`${MEXERICA_DOCS_ORIGIN}/_llms/en.txt`)
  expect(resolveSiteUrl(false, 'pt-br/bots/berga', 'pt-BR')).toBe(
    `${MEXERICA_DOCS_ORIGIN}/pt-br/bots/berga.md`,
  )
  expect(resolveSiteUrl(false, 'https://docs.mexerica.app/pt-br/quickstart.md', 'pt-BR')).toBe(
    `${MEXERICA_DOCS_ORIGIN}/pt-br/quickstart.md`,
  )
  expect(resolveSiteUrl(false, '/en/apps/cli.md', 'en')).toBe(
    `${MEXERICA_DOCS_ORIGIN}/en/apps/cli.md`,
  )

  for (const bad of [
    'https://evil.com/pt-br/bots/berga',
    'pt-br/../etc/passwd',
    'pt-br/bots/berga?foo=1',
    'pt-br/bots/berga#frag',
    'admin/secret',
  ]) {
    expect(() => resolveSiteUrl(false, bad, 'pt-BR')).toThrow('valid docs.mexerica.app path')
  }
})

test('fetches live docs with caching, same-origin redirects, truncation flag, Mintlify preamble stripping, and offline/404 fallback', async () => {
  let calls = 0
  const okFetch = (() => {
    calls += 1

    return Promise.resolve(
      new Response(
        '> ## Documentation Index\n> Fetch the complete documentation index.\n\n# Berga Online Doc',
        { status: 200 },
      ),
    )
  }) as unknown as typeof fetch

  const first = await MEXERICA_DOCS_TOOL.read(
    { actor },
    { sitePath: 'https://docs.mexerica.app/pt-br/bots/berga.md' },
    okFetch,
  )
  const second = await MEXERICA_DOCS_TOOL.read({ actor }, { sitePath: 'pt-br/bots/berga' }, okFetch)

  expect(first.source).toBe('docs.mexerica.app')
  expect(first.content).toBe('# Berga Online Doc')
  expect(second.content).toBe('# Berga Online Doc')
  expect(calls).toBe(1)

  clearDocsSiteCache()
  let hops = 0
  const sameOriginRedirect = (() => {
    hops += 1
    if (hops === 1) {
      return Promise.resolve(
        new Response(null, {
          status: 302,
          headers: { location: '/pt-br/bots/berga.md' },
        }),
      )
    }

    return Promise.resolve(new Response('# Redirected OK', { status: 200 }))
  }) as unknown as typeof fetch

  const redirected = await MEXERICA_DOCS_TOOL.read(
    { actor },
    { sitePath: 'pt-br/bots/berga-old' },
    sameOriginRedirect,
  )

  expect(redirected.source).toBe('docs.mexerica.app')
  expect(redirected.content).toBe('# Redirected OK')

  clearDocsSiteCache()
  const hugeFetch = (() =>
    Promise.resolve(
      new Response('a'.repeat(70 * 1024), { status: 200 }),
    )) as unknown as typeof fetch

  const huge = await MEXERICA_DOCS_TOOL.read({ actor }, { sitePath: 'en/quickstart' }, hugeFetch)

  expect(huge.source).toBe('docs.mexerica.app')
  expect('truncated' in huge ? huge.truncated : undefined).toBe(true)
  expect(huge.content?.length).toBeLessThanOrEqual(64 * 1024)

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

  const notFound = await MEXERICA_DOCS_TOOL.read(
    { actor },
    { sitePath: 'pt-br/does-not-exist' },
    (() => Promise.resolve(new Response('Not Found', { status: 404 }))) as unknown as typeof fetch,
  )

  expect(notFound.source).toBe('fallback')

  const offlineFetch = (() => Promise.reject(new Error('network down'))) as unknown as typeof fetch
  const offline = await MEXERICA_DOCS_TOOL.read({ actor }, { siteIndex: true }, offlineFetch)

  expect(offline.source).toBe('fallback')
  expect(offline.bundledDocs).toEqual(BUNDLED_DOCS)
})

test('a guide is navigable by section without sending the whole manual', async () => {
  const read = async (section?: string) =>
    (await MEXERICA_DOCS_TOOL.read({ actor }, { doc: 'bots-sessions-tasks', section })).content ??
    ''
  const list = await read('list')

  expect(list).toContain('2. Commands on Desktop')
  expect(list).not.toContain('/memories')
  const commands = await read('2')

  expect(commands).toBe(await read('Commands on Desktop'))
  expect(commands).toContain('/memories')
  expect(commands).not.toContain('Sending with no internet')
  expect(commands.length).toBeLessThan((await read()).length)
  expect(await read('Unknown')).toBe(list)
  expect(await read('999')).toBe(list)
})

test('a guide section brings the names on the person’s own screen, without a remote lookup', async () => {
  const ask = (locale: string) =>
    MEXERICA_DOCS_TOOL.read(
      { actor: { locale } },
      { doc: 'client-surfaces', section: 'Find an Appearance setting on Desktop' },
      () => {
        throw new Error('offline')
      },
    )

  expect(await ask('pt-BR')).toMatchObject({
    source: 'bundled',
    labels: {
      Settings: 'Configurações',
      Appearance: 'Aparência',
      'Time format': 'Formato da hora',
      '24-hour': '24 horas',
      'Tips while you wait': 'Dicas durante a espera',
    },
    labelsNote: expect.stringContaining('current choices are unknown'),
  })
  expect(await ask('es_MX')).toMatchObject({ labels: { Appearance: 'Apariencia' } })
  expect((await ask('en')).labels).toBeUndefined()
  expect((await ask('xx')).labels).toBeUndefined()
  const index = await MEXERICA_DOCS_TOOL.read(
    { actor },
    { doc: 'client-surfaces', section: 'list' },
  )

  expect(index.labels).toBeUndefined()
})

test('the Wiki guide distinguishes a live lookup from changing a publication', async () => {
  const guide = await MEXERICA_DOCS_TOOL.read(
    { actor },
    { doc: 'projects-drive-files', section: 'Two separate Wikis on Desktop' },
  )

  expect(guide.content).toContain('Look up each source in that turn')
  expect(guide.content).toContain('Checking a reference does not publish')
  expect(guide.content).toContain('Never ask the person to paste restricted text')
  expect(guide.content).toContain('withdrawal')
  expect(guide.content).not.toContain('Files and boards on Desktop')
})

test('guidance for comparing Wikis follows all four server switches independently', () => {
  const saved = {
    projectNotes: config.projectNotes,
    wikiReferences: config.wikiReferences,
    mexericaBotStorage: config.mexericaBotStorage,
  }

  try {
    for (let mask = 0; mask < 16; mask += 1) {
      config.projectNotes = Boolean(mask & 1)
      config.wikiReferences = Boolean(mask & 2)
      config.mexericaBotStorage = {
        ...saved.mexericaBotStorage,
        enabled: Boolean(mask & 4),
        shared: Boolean(mask & 8),
      }
      const flags = liveServerFlags()

      expect(flags['Project notes']).toBe(config.projectNotes)
      expect(flags['Team Wiki publications']).toBe((mask & 12) === 12)
      expect(flags['Compare both Wikis in a project job']).toBe(mask === 15)
    }
  } finally {
    Object.assign(config, saved)
  }
})
