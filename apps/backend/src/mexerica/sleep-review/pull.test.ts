import { expect, test } from 'bun:test'

import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { BotDispatchTransientError } from '@/mexerica/bot-dispatch/idempotency'

import { readPull } from './pull'

const commit = (digit: string, files = 2) =>
  Response.json({ state: 'open', head: { sha: digit.repeat(40) }, changed_files: files })
const signal = new AbortController().signal

let reply: (url: string) => Response

useGithubHttp({ githubFetch: async (url) => reply(url) })
useByosGithub({
  getInstallationToken: async () => ({ token: 'fixture', expiresAt: new Date() }),
})

test('when the head moves, the second snapshot is used and missing patches are listed', async () => {
  const pages = [
    commit('a'),
    Response.json([{ filename: 'outdated.ts', patch: '+old' }]),
    commit('b'),
    commit('b'),
    Response.json([{ filename: 'current.ts', patch: '+new' }, { filename: 'image.png' }]),
    commit('b'),
  ]

  reply = () => pages.shift()!
  expect(await readPull(77, 'acme/app', 7, signal)).toEqual({
    kind: 'diff',
    diff: {
      headSha: 'b'.repeat(40),
      files: [{ filename: 'current.ts', patch: '+new' }],
      unread: ['image.png'],
    },
  })
  expect(pages).toHaveLength(0)
})

test('a diff too large to review falls back before contacting the model', async () => {
  reply = () => commit('a', 101)
  expect(await readPull(77, 'acme/app', 7, signal)).toEqual({ kind: 'too_large' })

  reply = (url) =>
    url.includes('/files?')
      ? Response.json([{ filename: 'large.ts', patch: 'é'.repeat(75_000) }])
      : commit('a', 1)
  expect(await readPull(77, 'acme/app', 7, signal)).toEqual({ kind: 'too_large' })
})

test('server errors and rate limits can retry before an AI request', async () => {
  for (const status of [503, 429]) {
    reply = () => new Response(null, { status })
    await expect(readPull(77, 'acme/app', 7, signal)).rejects.toBeInstanceOf(
      BotDispatchTransientError,
    )
  }
})
