// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { useByosGithub } from '@/lib/test/doubles/byos-github'

import { registerGithubPullDetailRoute } from './pull-detail'

import type { GithubInstallationVariables } from '@/middleware/auth'

useByosGithub({
  getInstallationToken: () => Promise.resolve({ token: 'ghs_team', expiresAt: new Date() }),
})

type FetchInput = string | URL | Request

const SHA = 'abc123'

const pull = {
  number: 7,
  title: 'Fix',
  state: 'open',
  draft: false,
  body: null,
  merged: false,
  mergeable: true,
  mergeable_state: 'clean',
  user: { login: 'octocat', avatar_url: '' },
  labels: [],
  created_at: '2026-11-25T00:00:00Z',
  updated_at: '2026-11-25T00:00:00Z',
  html_url: 'https://github.com/acme/app/pull/7',
  head: { ref: 'fix', sha: SHA },
  base: { ref: 'main', sha: 'def456' },
  additions: 1,
  deletions: 0,
  changed_files: 1,
  commits: 1,
  comments: 0,
  review_comments: 0,
  requested_reviewers: [],
  assignees: [],
  milestone: null,
}

function checkRun(id: number, conclusion: string | null, headSha = SHA) {
  return {
    id,
    head_sha: headSha,
    name: 'backend',
    status: conclusion === null ? 'in_progress' : 'completed',
    conclusion,
    details_url: `https://github.com/acme/app/actions/runs/${String(id)}`,
    app: { id: 15368, name: 'GitHub Actions' },
  }
}

function serveGithub(checkRuns: unknown[]) {
  spyOn(globalThis, 'fetch').mockImplementation(((input: FetchInput) => {
    const path = new URL(input as string).pathname

    if (path.endsWith('/pulls/7')) return Promise.resolve(Response.json(pull))
    if (path.endsWith('/status'))
      return Promise.resolve(Response.json({ total_count: 0, state: 'pending', statuses: [] }))
    if (path.endsWith('/check-runs')) {
      return Promise.resolve(
        Response.json({ total_count: checkRuns.length, check_runs: checkRuns }),
      )
    }

    return Promise.resolve(Response.json([]))
  }) as typeof fetch)
}

const CHECKS_BY_REF = '/commits/refs/pull/7/head/check-runs'
const CHECKS_BY_SHA = `/commits/${SHA}/check-runs`

const refused = (status: number) => () => Promise.resolve(new Response('{}', { status }))
const after = (ms: number, response: () => Promise<Response>) => () =>
  Bun.sleep(ms).then(() => response())

/** Answers each path as told, `[]` otherwise, and returns the paths asked for, in order. */
function recordGithub(answers: Record<string, () => Promise<Response>>) {
  const paths: string[] = []

  spyOn(globalThis, 'fetch').mockImplementation(((input: FetchInput) => {
    const path = new URL(input as string).pathname.replace('/repos/acme/app', '')

    paths.push(path)

    return answers[path]?.() ?? Promise.resolve(Response.json([]))
  }) as typeof fetch)

  return paths
}

/** What GitHub answers for a pull request that does not exist. */
function missingPull(number: number) {
  const path = `/pulls/${String(number)}`

  return {
    [path]: after(20, refused(404)),
    [`${path}/reviews`]: refused(404),
    [`/issues/${String(number)}/comments`]: refused(404),
    [`${path}/comments`]: refused(403),
    [`${path}/commits`]: refused(404),
    [`${path}/files`]: refused(404),
    [`/commits/refs/pull/${String(number)}/head/check-runs`]: refused(422),
  }
}

async function shownChecks() {
  const res = await app.request('/repositories/acme/app/pulls/7')
  const body = (await res.json()) as { checks: { id: number; conclusion: string | null }[] }

  expect(res.status).toBe(200)

  return body.checks.map(({ id, conclusion }) => ({ id, conclusion }))
}

const app = new Hono<{ Variables: GithubInstallationVariables }>()

app.use('*', async (c, next) => {
  c.set('githubInstallationId', 7)
  await next()
})
app.onError((error, c) =>
  error instanceof AppError
    ? c.json({ code: error.code }, error.status as 404)
    : c.json({ code: String(error) }, 500),
)
registerGithubPullDetailRoute(app)

afterEach(() => {
  ;(globalThis.fetch as unknown as { mockRestore?: () => void }).mockRestore?.()
  setSystemTime()
})

describe('GET /repositories/:owner/:repo/pulls/:pullNumber', () => {
  test('a GitHub 503 answers github_unavailable', async () => {
    recordGithub({ '/pulls/7': refused(503) })
    const res = await app.request('/repositories/acme/app/pulls/7')

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ code: 'github_unavailable' })
  })

  test.each(['failure', 'cancelled', null])(
    'lists both jobs from different suites named backend with older conclusion %p',
    async (conclusion) => {
      serveGithub([
        { ...checkRun(100, conclusion), check_suite: { id: 10 } },
        { ...checkRun(200, 'success'), check_suite: { id: 20 } },
      ])

      const res = await app.request('/repositories/acme/app/pulls/7')

      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({
        checks: [
          { id: 100, conclusion, detailsUrl: 'https://github.com/acme/app/actions/runs/100' },
          { id: 200, conclusion: 'success' },
        ],
        checkCoverage: { state: 'complete', loaded: 2, total: 2 },
        blockers: conclusion === null ? [] : ['checks_failed'],
      })
    },
  )

  test('starts every read before the pull request answers', async () => {
    const answer = Promise.withResolvers<void>()
    const paths = recordGithub({
      '/pulls/7': async () => {
        await answer.promise

        return Response.json(pull)
      },
      [CHECKS_BY_REF]: () =>
        Promise.resolve(Response.json({ total_count: 1, check_runs: [checkRun(1, 'success')] })),
      [CHECKS_BY_SHA]: () =>
        Promise.resolve(Response.json({ total_count: 1, check_runs: [checkRun(1, 'success')] })),
    })
    const shown = shownChecks()

    await Bun.sleep(5)
    const early = [...paths]

    answer.resolve()

    expect(await shown).toEqual([{ id: 1, conclusion: 'success' }])
    expect(new Set(early)).toEqual(
      new Set([
        CHECKS_BY_REF,
        '/issues/7/comments',
        '/pulls/7',
        '/pulls/7/comments',
        '/pulls/7/commits',
        '/pulls/7/files',
        '/pulls/7/reviews',
      ]),
    )
    expect(paths).toHaveLength(9)
  })

  test('a missing pull request is not found, whatever the other reads answer first', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (error: unknown) => unhandled.push(error)

    process.on('unhandledRejection', onUnhandled)
    try {
      recordGithub(missingPull(404))
      const res = await app.request('/repositories/acme/app/pulls/404')

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ code: 'pull_not_found' })
      await Bun.sleep(5)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  test('reading a missing pull request again costs one call, for a while', async () => {
    const paths = recordGithub(missingPull(405))
    const read = async () => {
      paths.length = 0
      const res = await app.request('/repositories/acme/app/pulls/405')

      expect(await res.json()).toEqual({ code: 'pull_not_found' })

      return paths.length
    }

    expect(await read()).toBe(7)
    // A link chip on screen reads it again every minute.
    for (let minute = 1; minute <= 15; minute++) {
      setSystemTime(Date.now() + 60_000)
      expect(await read()).toBe(1)
    }
    setSystemTime(Date.now() + 11 * 60_000)
    expect(await read()).toBe(7)
  })

  test('a pull request that can be read again answers in full', async () => {
    const answers: Record<string, () => Promise<Response>> = { '/pulls/7': refused(404) }
    const paths = recordGithub(answers)

    expect((await app.request('/repositories/acme/app/pulls/7')).status).toBe(404)
    answers['/pulls/7'] = () => Promise.resolve(Response.json(pull))
    answers[CHECKS_BY_REF] = () =>
      Promise.resolve(Response.json({ total_count: 1, check_runs: [checkRun(1, 'success')] }))

    expect(await shownChecks()).toEqual([{ id: 1, conclusion: 'success' }])
    paths.length = 0
    answers['/pulls/7'] = after(5, () => Promise.resolve(Response.json(pull)))
    const shown = shownChecks()

    await Bun.sleep(1)
    expect(paths).toHaveLength(7)
    await shown
  })

  test.each([
    ['is behind with an old failure', [checkRun(1, 'failure', 'older')]],
    ['has no checks yet', []],
  ])('shows the checks of the right commit when the ref %s', async (_, byRef) => {
    const paths = recordGithub({
      '/pulls/7': () => Promise.resolve(Response.json(pull)),
      [CHECKS_BY_REF]: () =>
        Promise.resolve(Response.json({ total_count: byRef.length, check_runs: byRef })),
      [CHECKS_BY_SHA]: () =>
        Promise.resolve(Response.json({ total_count: 1, check_runs: [checkRun(2, 'success')] })),
    })

    expect(await shownChecks()).toEqual([{ id: 2, conclusion: 'success' }])
    expect(paths).toContain(CHECKS_BY_SHA)
  })

  test.each([404, 422, 500])('reads by commit when the ref answers %i', async (status) => {
    recordGithub({
      '/pulls/7': () => Promise.resolve(Response.json(pull)),
      [CHECKS_BY_REF]: refused(status),
      [CHECKS_BY_SHA]: () =>
        Promise.resolve(Response.json({ total_count: 1, check_runs: [checkRun(2, 'success')] })),
    })

    expect(await shownChecks()).toEqual([{ id: 2, conclusion: 'success' }])
  })

  test('shows the pull request without checks when the app cannot read them', async () => {
    const paths = recordGithub({
      '/pulls/7': () => Promise.resolve(Response.json(pull)),
      [CHECKS_BY_REF]: refused(403),
      [CHECKS_BY_SHA]: refused(403),
    })

    expect(await shownChecks()).toEqual([])
    expect(paths).toHaveLength(10)
  })

  test('keeps the PR and marks the checks unavailable when CI fails to load', async () => {
    recordGithub({
      '/pulls/7': () => Promise.resolve(Response.json(pull)),
      [CHECKS_BY_REF]: refused(422),
      [CHECKS_BY_SHA]: refused(500),
    })
    const res = await app.request('/repositories/acme/app/pulls/7')

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ checkCoverage: { state: 'unavailable' } })
  })
})

test('returns simultaneous blockers and marks an unread later check page', async () => {
  const track = Array.from({ length: 100 }, (_, i) => ({
    ...checkRun(i + 1, i === 1 ? 'failure' : 'success'),
    name: `check-${String(i + 1)}`,
  }))

  spyOn(globalThis, 'fetch').mockImplementation(((input: FetchInput) => {
    const { pathname, searchParams } = new URL(input as string)

    if (pathname.endsWith('/pulls/19'))
      return Promise.resolve(Response.json({ ...pull, mergeable: false, mergeable_state: 'dirty' }))
    if (pathname.endsWith('/reviews'))
      return Promise.resolve(
        Response.json([{ id: 9, user: { login: 'carol' }, state: 'CHANGES_REQUESTED' }]),
      )
    if (pathname.endsWith('/status'))
      return Promise.resolve(Response.json({ total_count: 0, state: 'pending', statuses: [] }))
    if (pathname.endsWith('/check-runs'))
      return searchParams.get('page') === '2'
        ? refused(403)()
        : Promise.resolve(Response.json({ total_count: 101, check_runs: track }))

    return Promise.resolve(Response.json([]))
  }) as typeof fetch)

  const res = await app.request('/repositories/acme/app/pulls/19')

  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({
    blockers: ['checks_failed', 'changes_requested', 'conflict'],
    checkCoverage: { state: 'partial', loaded: 100, total: 101 },
    reviewsComplete: true,
  })
})

test('discards the detail when the head changes before its last read', async () => {
  let reads = 0

  recordGithub({
    '/pulls/9': async () => {
      reads++

      return Response.json(
        reads === 1 ? pull : { ...pull, head: { ...pull.head, sha: 'new-head' } },
      )
    },
    [CHECKS_BY_SHA]: async () =>
      Response.json({ total_count: 1, check_runs: [checkRun(1, 'success')] }),
  })
  const res = await app.request('/repositories/acme/app/pulls/9')

  expect(res.status).toBe(409)
  expect(await res.json()).toEqual({ code: 'pull_revision_unconfirmed' })
  expect(reads).toBe(2)
})
