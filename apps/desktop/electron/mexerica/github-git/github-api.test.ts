// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPull, findOpenPull } from './github-api.ts'
import { GithubGitError } from './network.ts'

test('finds an open pull request with bearer auth and accepts only GitHub URLs', async () => {
  const requests: { url: string; init?: RequestInit }[] = []
  const fetchImpl = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    requests.push({ url: String(input), init })

    return new Response(
      JSON.stringify([
        {
          html_url: 'https://github.com/acme/app/pull/7',
          number: 7,
          head: { ref: 'mep/task' },
        },
      ]),
      { status: 200 },
    )
  }
  const pull = await findOpenPull({
    owner: 'acme',
    repo: 'app',
    branch: 'mep/task',
    token: 'ghs_secret_network',
    fetchImpl,
  })

  assert.deepEqual(pull, { url: 'https://github.com/acme/app/pull/7', number: 7 })
  assert.equal(
    requests[0].url,
    'https://api.github.com/repos/acme/app/pulls?head=acme%3Amep%2Ftask&state=open',
  )
  assert.equal(requests[0].init?.method, undefined)
  assert.equal(
    (requests[0].init?.headers as Record<string, string>).Authorization,
    'Bearer ghs_secret_network',
  )
  assert.equal(
    (requests[0].init?.headers as Record<string, string>).Accept,
    'application/vnd.github+json',
  )
})

test('creates a pull request and rejects invalid responses without leaking the body', async () => {
  let posted: unknown
  const fetchImpl = async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    posted = JSON.parse(String(init?.body))
    assert.equal(init?.method, 'POST')

    return new Response(
      JSON.stringify({ html_url: 'https://github.com/acme/app/pull/9', number: 9 }),
      { status: 201 },
    )
  }
  const pull = await createPull({
    owner: 'acme',
    repo: 'app',
    title: 'Add feature',
    head: 'mep/task',
    base: 'main',
    body: 'Changes from mep/task.',
    token: 'ghs_secret_network',
    fetchImpl,
  })

  assert.deepEqual(pull, { url: 'https://github.com/acme/app/pull/9', number: 9 })
  assert.deepEqual(posted, {
    title: 'Add feature',
    head: 'mep/task',
    base: 'main',
    body: 'Changes from mep/task.',
  })

  await assert.rejects(
    () =>
      findOpenPull({
        owner: 'acme',
        repo: 'app',
        branch: 'main',
        token: 'ghs_secret_network',
        fetchImpl: async () =>
          new Response(`{"message":"bad token ghs_secret_network"}`, { status: 403 }),
      }),
    (error: unknown) => {
      assert.ok(error instanceof GithubGitError)
      assert.equal(error.kind, 'auth')
      assert.ok(!error.message.includes('ghs_secret_network'))
      assert.ok(!error.message.includes('bad token'))

      return true
    },
  )
  await assert.rejects(
    () =>
      findOpenPull({
        owner: 'acme',
        repo: 'app',
        branch: 'main',
        token: 'ghs_secret_network',
        fetchImpl: async () =>
          new Response(
            JSON.stringify([{ html_url: 'https://gitlab.com/acme/app/pull/1', number: 1 }]),
            {
              status: 200,
            },
          ),
      }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'unknown',
  )
})

test('maps network failures and aborts', async () => {
  await assert.rejects(
    () =>
      findOpenPull({
        owner: 'acme',
        repo: 'app',
        branch: 'main',
        token: 'ghs_secret_network',
        fetchImpl: async () => {
          throw new TypeError('fetch failed')
        },
      }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'network',
  )
  const controller = new AbortController()

  controller.abort()
  await assert.rejects(
    () =>
      findOpenPull({
        owner: 'acme',
        repo: 'app',
        branch: 'main',
        token: 'ghs_secret_network',
        signal: controller.signal,
        fetchImpl: async () => {
          throw new TypeError('fetch failed')
        },
      }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'cancelled',
  )
})
