import { beforeEach, expect, test } from 'bun:test'

import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useGithubHttp } from '@/lib/test/doubles/github-http'

import { readPull } from './github-pull-health'

const sha = 'a'.repeat(40)
const passed = (id: number) => ({
  id,
  name: `job-${String(id)}`,
  status: 'completed',
  conclusion: 'success',
})
const ok = (id: number) => ({ id, context: `status-${String(id)}`, state: 'success' })

let runs: ReturnType<typeof passed>[] = []
let statuses: ReturnType<typeof ok>[] = []
let combined = 'success'
let unreadablePage = 0

useByosGithub({ getInstallationToken: async () => ({ token: 'token', expiresAt: new Date() }) })
useGithubHttp({
  githubFetch: async (url) => {
    const { pathname, searchParams } = new URL(url)
    const page = Number(searchParams.get('page') ?? 1)
    const size = Number(searchParams.get('per_page') ?? 30)
    const slice = <T>(all: T[]) => all.slice((page - 1) * size, page * size)

    if (page === unreadablePage) return Response.json({}, { status: 502 })
    if (pathname.endsWith('/check-runs'))
      return Response.json({ total_count: runs.length, check_runs: slice(runs) })
    if (pathname.endsWith('/status'))
      return Response.json({
        state: combined,
        total_count: statuses.length,
        statuses: slice(statuses),
      })
    if (pathname.endsWith('/reviews')) return Response.json([])

    return Response.json({ state: 'open', mergeable_state: 'clean', head: { sha } })
  },
})
beforeEach(() => {
  runs = Array.from({ length: 101 }, (_, index) => passed(index + 1))
  statuses = Array.from({ length: 31 }, (_, index) => ok(index + 1))
  combined = 'success'
  unreadablePage = 0
})

const read = () => readPull(12, 'acme/app', 56)

test('CI is read past the first page of check runs and of statuses', async () => {
  expect((await read())?.ci?.summary).toBe('GitHub CI finished on aaaaaaa: passed.')

  runs[100] = { ...runs[100]!, conclusion: 'failure' }
  const failedRun = await read()

  expect(failedRun?.health).toBe('checks_failed')
  expect(failedRun?.ci?.summary).toBe('GitHub CI finished on aaaaaaa: failed (job-101).')

  runs[100] = passed(101)
  statuses[30] = { ...statuses[30]!, state: 'pending' }
  combined = 'pending'
  expect((await read())?.ci).toBeNull()
})

test('a page that cannot be read leaves CI unsettled', async () => {
  unreadablePage = 2

  expect((await read())?.ci).toBeNull()
})
