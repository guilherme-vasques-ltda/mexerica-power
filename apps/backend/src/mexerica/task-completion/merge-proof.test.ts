import { afterAll, beforeEach, expect, setSystemTime, test } from 'bun:test'

import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useGithubHttp } from '@/lib/test/doubles/github-http'

import { forgetMergeProofs, mergeProof, PROOF_MS, RETRY_MS } from './merge-proof'

import type { SessionResource } from '@/lib/agent/session-resources'

const mergedAt = new Date('2026-01-01T00:00:00Z')
let calls = 0
let conclusion = 'success'
let refusal: Response | undefined
let during: (() => void) | undefined
let number = 0

useByosGithub({
  getInstallationToken: async () => ({ token: 'fixture', expiresAt: '2030-01-01T00:00:00Z' }),
})
useGithubHttp({
  githubFetch: async (url) => {
    calls++
    if (refusal) return refusal.clone()
    if (url.includes('/reviews')) return Response.json([])
    if (url.endsWith('/status')) return Response.json({ total_count: 0 })
    if (url.includes('/check-runs')) {
      during?.()

      return Response.json({
        total_count: 1,
        check_runs: [{ id: 1, name: 'CI', status: 'completed', conclusion }],
      })
    }

    return Response.json({
      state: 'closed',
      merged: true,
      draft: false,
      merged_at: mergedAt.toISOString(),
      head: { sha: 'a'.repeat(40) },
      base: { repo: { id: 34 } },
      requested_reviewers: [],
      requested_teams: [],
    })
  },
})

const prove = (recent = true) =>
  mergeProof(
    12,
    {
      resourceId: `34/${String(number)}`,
      repository: 'acme/example',
      number,
    } as SessionResource & {
      repository: string
      number: number
    },
    mergedAt,
    recent,
  )
const event = (name: string, body: object, repository = 34) =>
  forgetMergeProofs(name, { installation: { id: 12 }, repository: { id: repository }, ...body })

/** Whether the next listing asks GitHub again. */
async function asksAgain() {
  const before = calls

  await prove()

  return calls > before
}

beforeEach(() => {
  setSystemTime(new Date('2026-02-01T00:00:00Z'))
  number++
  conclusion = 'success'
  refusal = undefined
  during = undefined
})
afterAll(() => {
  setSystemTime()
})

test('a list reuses a proof until it is too old; a check that is not for a list always asks', async () => {
  expect(await prove()).toBe(true)
  setSystemTime(Date.now() + PROOF_MS - 1)
  expect(await asksAgain()).toBe(false)
  conclusion = 'failure'
  setSystemTime(Date.now() + 1)
  expect(await prove()).toBe(false)

  conclusion = 'success'
  expect(await prove()).toBe(true)
  conclusion = 'failure'
  expect(await prove(false)).toBe(false)
  expect(await prove()).toBe(false)
})

test('an event that can undo a proof drops it; a passed check, another pull or repository does not', async () => {
  await prove()
  event('check_suite', { check_suite: { conclusion: 'success' } })
  event('status', { state: 'success' })
  event('check_suite', { check_suite: { conclusion: 'failure' } }, 3)
  event('pull_request_review', { pull_request: { number: Number(`${String(number)}0`) } })
  expect(await asksAgain()).toBe(false)

  for (const [name, body] of [
    ['check_suite', { check_suite: { conclusion: 'failure' } }],
    ['check_suite', { check_suite: { conclusion: null } }],
    ['status', { state: 'pending' }],
    ['pull_request', { pull_request: { number } }],
    ['pull_request_review', { pull_request: { number } }],
  ] as const) {
    event(name, body)
    expect(await asksAgain()).toBe(true)
  }
})

test('an answer that an event overtook is not kept', async () => {
  during = () => event('pull_request_review', { pull_request: { number } })
  await prove()
  during = undefined
  expect(await asksAgain()).toBe(true)
  expect(await asksAgain()).toBe(false)
})

test('an outage or a spent quota is no answer, and a list waits before asking again', async () => {
  for (const response of [
    new Response('', { status: 429 }),
    new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
    new Response('', { status: 502 }),
  ]) {
    number++
    refusal = response
    await expect(prove()).rejects.toThrow('GitHub gave no answer')
    refusal = undefined
    const before = calls

    await expect(prove()).rejects.toThrow('a moment ago')
    expect(calls).toBe(before)
    setSystemTime(Date.now() + RETRY_MS)
    expect(await prove()).toBe(true)
  }
  // A denial is an answer.
  number++
  refusal = new Response('Resource not accessible by integration', { status: 403 })
  expect(await prove()).toBe(false)
})
