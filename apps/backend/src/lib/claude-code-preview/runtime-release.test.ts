// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import {
  newerRuntimeVersion,
  NUPHOS_RUNTIME_REPOSITORY,
  RUNTIME_RELEASES_URL,
  runtimeVersionAtLeast,
  stableRuntimeVersion,
} from './runtime-release'

const RELEASES_API = RUNTIME_RELEASES_URL.replace(
  'https://github.com/',
  'https://api.github.com/repos/',
)

type FetchInput = string | URL | Request

test('release comparisons use numeric semver and never offer downgrades or prereleases', () => {
  expect(newerRuntimeVersion('0.1.10', '0.1.9')).toBe(true)
  expect(newerRuntimeVersion('0.2.0', '0.1.99')).toBe(true)
  expect(newerRuntimeVersion('0.1.3', '0.1.3')).toBe(false)
  expect(newerRuntimeVersion('0.1.3', '0.1.4')).toBe(false)
  expect(newerRuntimeVersion('0.1.5-beta.1', '0.1.4')).toBe(false)
  expect(stableRuntimeVersion('latest')).toBe(false)
  expect(stableRuntimeVersion(undefined)).toBe(false)
})

test('a floor is met by its own version and everything newer, and by nothing else', () => {
  expect(runtimeVersionAtLeast('0.95.0', '0.95.0')).toBe(true)
  expect(runtimeVersionAtLeast('0.94.9', '0.95.0')).toBe(false)
  expect(runtimeVersionAtLeast('0.100.0', '0.95.0')).toBe(true)
  expect(runtimeVersionAtLeast('1.0.0', '0.95.0')).toBe(true)
  // Never guessed at: a prerelease or an unparseable value is no version at all.
  expect(runtimeVersionAtLeast('0.95.0-beta.1', '0.95.0')).toBe(false)
  expect(runtimeVersionAtLeast('dev', '0.95.0')).toBe(false)
})

test('runtime discovery skips other components, follows pages and reads no other feed', async () => {
  const { latestRuntimeRelease, resetRuntimeReleaseCache } = await import('./runtime-release')

  resetRuntimeReleaseCache()
  const originalFetch = globalThis.fetch
  const image = (version: string, provider = 'codex') =>
    `${NUPHOS_RUNTIME_REPOSITORY}:${version}-${provider}`
  const requests: string[] = []
  let responses: Response[] = []

  globalThis.fetch = (async (url: FetchInput) => {
    requests.push(url instanceof Request ? url.url : String(url))
    const response = responses.shift()

    if (!response) throw new Error('Unexpected request')

    return response
  }) as typeof fetch

  try {
    responses = [
      Response.json(
        [
          { tag_name: 'desktop-v99.0.0' },
          { tag_name: 'v88.0.0' },
          { tag_name: 'runtime-v9.0.0', draft: true },
          { tag_name: 'runtime-v8.0.0', prerelease: true },
          { tag_name: 'runtime-v7.0.0-beta.1' },
        ],
        {
          headers: {
            link: `<${RELEASES_API}?page=2>; rel="next"`,
          },
        },
      ),
      Response.json([{ tag_name: 'runtime-v0.1.10', body: image('0.1.10') }]),
    ]
    expect(await latestRuntimeRelease('codex', true)).toEqual({
      version: '0.1.10',
      url: `${RUNTIME_RELEASES_URL}/tag/runtime-v0.1.10`,
      body: image('0.1.10'),
    })
    expect(requests).toHaveLength(2)
    expect(requests[1]).toContain('page=2')
    expect(await latestRuntimeRelease('claude-code')).toBeNull()
    expect(requests).toHaveLength(2)

    resetRuntimeReleaseCache()
    requests.length = 0
    responses = [
      Response.json([
        { tag_name: 'runtime-v0.1.9', body: 'ghcr.io/nuphos/runtime:0.1.9-codex' },
        { tag_name: 'runtime-v0.1.8', body: 'ghcr.io/zeabur/nuphos-runtime:0.1.8-codex' },
      ]),
    ]
    // A release that advertises another registry's image is not this server's release,
    // and an empty answer is final: no other repository is asked.
    expect(await latestRuntimeRelease('codex', true)).toBeNull()
    expect(requests).toEqual([`${RELEASES_API}?per_page=100&page=1`])

    resetRuntimeReleaseCache()
    responses = [new Response('', { status: 403 })]
    expect(await latestRuntimeRelease('codex', true)).toBeNull()
    responses = [Response.json({ unexpected: true })]
    expect(await latestRuntimeRelease('codex', true)).toBeNull()
    resetRuntimeReleaseCache()
    responses = [
      Response.json([{ tag_name: 'runtime-v0.1.11', prerelease: true, body: image('0.1.11') }]),
    ]
    expect(await latestRuntimeRelease('codex', true)).toBeNull()
  } finally {
    globalThis.fetch = originalFetch
    resetRuntimeReleaseCache()
  }
})

test('each provider follows the newest release that published it', async () => {
  const { latestRuntimeRelease, resetRuntimeReleaseCache } = await import('./runtime-release')

  resetRuntimeReleaseCache()
  const originalFetch = globalThis.fetch
  const image = (version: string, provider: string) =>
    `${NUPHOS_RUNTIME_REPOSITORY}:${version}-${provider}`
  const all = ['claude-code', 'codex', 'grok', 'antigravity', 'opencode', 'dsh']

  globalThis.fetch = (async (_url: FetchInput) =>
    Response.json([
      { tag_name: 'runtime-v0.2.1', body: image('0.2.1', 'claude-code') },
      {
        tag_name: 'runtime-v0.2.0',
        body: all.map((provider) => image('0.2.0', provider)).join('\n'),
      },
    ])) as typeof fetch

  try {
    // A Claude-only release must not hide the others after a restart.
    expect((await latestRuntimeRelease('claude-code', true))?.version).toBe('0.2.1')
    expect((await latestRuntimeRelease('grok'))?.version).toBe('0.2.0')
    expect((await latestRuntimeRelease('antigravity'))?.version).toBe('0.2.0')
    expect((await latestRuntimeRelease('opencode'))?.version).toBe('0.2.0')
    expect((await latestRuntimeRelease('dsh'))?.version).toBe('0.2.0')
  } finally {
    globalThis.fetch = originalFetch
    resetRuntimeReleaseCache()
  }
})

test('the optional read token reaches only the GitHub API, never through a redirect, and its absence is no error', async () => {
  const { config } = await import('@/config')
  const { latestCliRelease, latestRuntimeRelease, resetRuntimeReleaseCache } =
    await import('./runtime-release')
  const originalFetch = globalThis.fetch
  const originalToken = config.mexericaRuntimeReleases.releasesToken
  const seen: {
    url: string
    authorization: string | null
    redirect?: NonNullable<RequestInit['redirect']>
  }[] = []

  globalThis.fetch = (async (url: FetchInput, init?: RequestInit) => {
    seen.push({
      url: url instanceof Request ? url.url : url.toString(),
      authorization: new Headers(init?.headers).get('authorization'),
      redirect: init?.redirect,
    })

    return new Response('', { status: 404 })
  }) as typeof fetch

  try {
    resetRuntimeReleaseCache()
    config.mexericaRuntimeReleases.releasesToken = ''
    expect(await latestRuntimeRelease('codex', true)).toBeNull()
    expect(await latestCliRelease()).toBeNull()
    expect(seen.map((request) => request.authorization)).toEqual([null, null])

    resetRuntimeReleaseCache()
    seen.length = 0
    config.mexericaRuntimeReleases.releasesToken = 'read-only'
    await latestRuntimeRelease('codex', true)
    await latestCliRelease()
    expect(seen).toHaveLength(2)
    for (const request of seen) {
      expect(request.url.startsWith(`${RELEASES_API}?`)).toBe(true)
      expect(request.authorization).toBe('Bearer read-only')
      expect(request.redirect).toBe('error')
    }
  } finally {
    config.mexericaRuntimeReleases.releasesToken = originalToken
    globalThis.fetch = originalFetch
    resetRuntimeReleaseCache()
  }
})
