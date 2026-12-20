import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useGithubHttp } from '@/lib/test/doubles/github-http'

import { findGithubConfirmationComment } from './github-api'
import { BotDispatchTransientError } from './idempotency'
import { findLinearConfirmationComment } from './linear-api'
import { formatConfirmationMarker } from './parser'

import type { LinearWorkspaceBinding } from '@/models'

const TEAM_OID = new ObjectId('65f000000000000000000088')
const BINDING_OID = new ObjectId('65f000000000000000000089')

type GithubPageHandler = (page: number, url: URL) => Response
let githubHandler: GithubPageHandler = (_page, _url) => Response.json([])
const githubRequestedUrls: string[] = []

useByosSecrets({
  decryptLinearSecret: (env) => env.ciphertext,
})
useByosGithub({
  getInstallationToken: () =>
    Promise.resolve({ token: 'ghs_reconcile', expiresAt: new Date(Date.now() + 3600_000) }),
})
useGithubHttp({
  githubFetch: (input: string) => {
    githubRequestedUrls.push(input)
    const url = new URL(input)
    const page = Number(url.searchParams.get('page') ?? '1')

    return Promise.resolve(githubHandler(page, url))
  },
})

function makeLinearBinding(): LinearWorkspaceBinding {
  return {
    id: BINDING_OID,
    label: 'Acme Linear',
    workspaceId: 'org-1',
    workspaceName: 'Acme',
    organizationUrlKey: 'acme',
    accountId: 'linear-app-viewer',
    accountName: 'Mexerica Bot',
    scope: 'read write',
    encryptedAccessToken: {
      v: 1,
      alg: 'A256GCM',
      keyId: 'k1',
      iv: '',
      authTag: '',
      ciphertext: '',
    },
    createdAt: new Date(),
  } as unknown as LinearWorkspaceBinding
}

beforeEach(() => {
  githubRequestedUrls.length = 0
  githubHandler = (_page, _url) => Response.json([])
})

function githubCommentUser(index: number) {
  if (index === 0) return { login: 'attacker', type: 'User' }
  if (index === 1) return { login: 'evil-app[bot]', type: 'Bot' }

  return { login: 'human', type: 'User' }
}

describe('GitHub confirmation comment reconciliation (pagination, authorship, fail-closed)', () => {
  const marker = formatConfirmationMarker('abc1234567890def')

  test('paginates past >30/>100 comments, rejects spoofed markers from other authors, and matches app bot comment on page 2', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({
      id: 1000 + i,
      // Spoofed comment by human user AND spoofed comment by another bot on page 1.
      body: i === 0 || i === 1 ? `Fake ${marker}` : `Normal comment ${String(i)}`,
      user: githubCommentUser(i),
    }))
    const page2 = [
      { id: 2001, body: `Another comment`, user: { login: 'human', type: 'User' } },
      {
        id: 2002,
        body: `Iniciado pelo bot **QA**\n${marker}`,
        user: { login: 'mexerica[bot]', type: 'Bot' },
      },
    ]

    githubHandler = (page) => {
      if (page === 1) {
        return Response.json(page1, {
          headers: {
            link: '<https://api.github.com/repos/acme/app/issues/56/comments?page=2>; rel="next"',
          },
        })
      }

      return Response.json(page2)
    }

    const found = await findGithubConfirmationComment(77, 'acme/app', 56, marker, {
      appSlug: 'mexerica',
      since: new Date('2026-12-17T00:00:00Z'),
    })

    expect(found).toBe('2002')
    expect(githubRequestedUrls).toHaveLength(2)
    expect(githubRequestedUrls[0]).toContain('per_page=100')
    expect(githubRequestedUrls[0]).toContain('since=2026-12-17T00%3A00%3A00.000Z')
  })

  test('returns undefined ONLY when all pages are exhausted without a genuine app bot comment', async () => {
    githubHandler = () =>
      Response.json([
        { id: 3001, body: `Spoofed ${marker}`, user: { login: 'attacker', type: 'User' } },
        { id: 3002, body: `Spoofed ${marker}`, user: { login: 'mexerica[bot]', type: 'User' } },
      ])

    const found = await findGithubConfirmationComment(77, 'acme/app', 56, marker, {
      appSlug: 'mexerica',
    })

    expect(found).toBeUndefined()
  })

  test('fails closed with BotDispatchTransientError on HTTP errors or incomplete pagination', async () => {
    githubHandler = () => new Response('Forbidden', { status: 403 })
    await expect(
      findGithubConfirmationComment(77, 'acme/app', 56, marker, { appSlug: 'mexerica' }),
    ).rejects.toBeInstanceOf(BotDispatchTransientError)

    // Inconclusive pagination (>10 pages with rel="next" still present) refuses to treat as absent.
    githubRequestedUrls.length = 0
    githubHandler = (page) =>
      Response.json([{ id: page, body: 'other', user: { login: 'human', type: 'User' } }], {
        headers: {
          link: `<https://api.github.com/repos/acme/app/issues/56/comments?page=${String(page + 1)}>; rel="next"`,
        },
      })
    await expect(
      findGithubConfirmationComment(77, 'acme/app', 56, marker, { appSlug: 'mexerica' }),
    ).rejects.toBeInstanceOf(BotDispatchTransientError)
    expect(githubRequestedUrls).toHaveLength(10)
  })
})

function makeLinearMockFetch(
  mode: 'paginate' | 'error' | 'exhaust' | 'missing_page_info',
  marker: string,
) {
  let pagesSeen = 0
  const mockFetch = ((_url: string | URL, init?: RequestInit) => {
    pagesSeen += 1
    if (mode === 'error') {
      return Promise.resolve(
        new Response(JSON.stringify({ errors: [{ message: 'GraphQL boom' }] }), { status: 200 }),
      )
    }
    if (mode === 'missing_page_info') {
      return Promise.resolve(
        Response.json({
          data: {
            viewer: { id: 'linear-app-viewer' },
            issue: {
              comments: {
                nodes: [],
                pageInfo: {},
              },
            },
          },
        }),
      )
    }
    if (mode === 'exhaust') {
      return Promise.resolve(
        Response.json({
          data: {
            viewer: { id: 'linear-app-viewer' },
            issue: {
              comments: {
                nodes: [
                  {
                    id: `c-${String(pagesSeen)}`,
                    body: 'other',
                    createdAt: '2026-12-17T00:05:00Z',
                    user: { id: 'other-user' },
                  },
                ],
                pageInfo: { hasPreviousPage: true, startCursor: `cur-${String(pagesSeen)}` },
              },
            },
          },
        }),
      )
    }
    const rawBody = typeof init?.body === 'string' ? init.body : '{}'
    const parsed = JSON.parse(rawBody) as { variables?: { before?: string } }

    if (!parsed.variables?.before) {
      return Promise.resolve(
        Response.json({
          data: {
            viewer: { id: 'linear-app-viewer' },
            issue: {
              comments: {
                nodes: [
                  // Spoofed marker authored by an external user on the newest page -> MUST be ignored.
                  {
                    id: 'spoof-1',
                    body: `Spoofed ${marker}`,
                    createdAt: '2026-12-17T00:05:00Z',
                    user: { id: 'external-attacker' },
                  },
                ],
                pageInfo: { hasPreviousPage: true, startCursor: 'cursor-page-1' },
              },
            },
          },
        }),
      )
    }

    return Promise.resolve(
      Response.json({
        data: {
          viewer: { id: 'linear-app-viewer' },
          issue: {
            comments: {
              nodes: [
                {
                  id: 'real-lin-comment-99',
                  body: `Iniciado pelo bot **Triage**\n${marker}`,
                  createdAt: '2026-12-17T00:01:00Z',
                  user: { id: 'linear-app-viewer' },
                },
              ],
              pageInfo: { hasPreviousPage: false, startCursor: null },
            },
          },
        },
      }),
    )
  }) as unknown as typeof fetch

  return { mockFetch, getPagesSeen: () => pagesSeen }
}

async function withMockFetch<T>(mockFetch: typeof fetch, fn: () => Promise<T>): Promise<T> {
  const origFetch = globalThis.fetch

  Reflect.set(globalThis, 'fetch', mockFetch)
  try {
    return await fn()
  } finally {
    Reflect.set(globalThis, 'fetch', origFetch)
  }
}

describe('Linear confirmation comment reconciliation (pagination, authorship, fail-closed)', () => {
  const marker = formatConfirmationMarker('fed0987654321abc')

  test('paginates backwards via startCursor, rejects spoofed markers, and fails closed on errors/incomplete pages', async () => {
    const binding: LinearWorkspaceBinding = {
      ...makeLinearBinding(),
      encryptedAccessToken: {
        v: 1,
        alg: 'A256GCM',
        keyId: 'k1',
        iv: 'iv',
        authTag: 'tag',
        ciphertext: 'lin_tok_test',
      },
      accessTokenExpiresAt: new Date(Date.now() + 12 * 3600_000),
    }

    const paginated = makeLinearMockFetch('paginate', marker)
    const found = await withMockFetch(paginated.mockFetch, () =>
      findLinearConfirmationComment(TEAM_OID, binding, 'issue-1', marker),
    )

    expect(found).toBe('real-lin-comment-99')
    expect(paginated.getPagesSeen()).toBe(2)

    const errored = makeLinearMockFetch('error', marker)

    await expect(
      withMockFetch(errored.mockFetch, () =>
        findLinearConfirmationComment(TEAM_OID, binding, 'issue-1', marker),
      ),
    ).rejects.toBeInstanceOf(BotDispatchTransientError)

    const exhausted = makeLinearMockFetch('exhaust', marker)

    await expect(
      withMockFetch(exhausted.mockFetch, () =>
        findLinearConfirmationComment(TEAM_OID, binding, 'issue-1', marker),
      ),
    ).rejects.toBeInstanceOf(BotDispatchTransientError)
    expect(exhausted.getPagesSeen()).toBe(10)

    // Missing/non-boolean pageInfo.hasPreviousPage fails closed instead of treating pagination as complete.
    const missingPageInfo = makeLinearMockFetch('missing_page_info', marker)

    await expect(
      withMockFetch(missingPageInfo.mockFetch, () =>
        findLinearConfirmationComment(TEAM_OID, binding, 'issue-1', marker),
      ),
    ).rejects.toBeInstanceOf(BotDispatchTransientError)
  })
})
