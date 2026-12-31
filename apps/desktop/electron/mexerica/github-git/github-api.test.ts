// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPull, createRepository, findOpenPull } from './github-api.ts'
import { GithubGitError } from './network.ts'

const sha = 'c'.repeat(40)
const repo = { full_name: 'acme/app' }
const target = { branch: 'mep/task', base: 'main', expectedHead: sha }
const returned = {
  head: { ref: target.branch, sha, repo },
  base: { ref: target.base, repo },
  state: 'open',
}

test('finds an open pull request with bearer auth and accepts only GitHub URLs', async () => {
  const requests: { url: string; init?: RequestInit }[] = []
  const fetchImpl = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    requests.push({ url: String(input), init })

    return new Response(
      JSON.stringify([
        {
          html_url: 'https://github.com/acme/app/pull/7',
          number: 7,
          ...returned,
        },
      ]),
      { status: 200 },
    )
  }
  const pull = await findOpenPull({
    owner: 'acme',
    repo: 'app',
    ...target,
    token: 'ghs_secret_network',
    fetchImpl,
  })

  assert.deepEqual(pull, { url: 'https://github.com/acme/app/pull/7', number: 7 })
  assert.equal(
    requests[0].url,
    'https://api.github.com/repos/acme/app/pulls?head=acme%3Amep%2Ftask&base=main&state=open',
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
    if (!init?.method) {
      assert.match(String(_input), /git\/ref\/heads\/mep\/task$/)

      return Response.json({ object: { sha } })
    }
    posted = JSON.parse(String(init?.body))
    assert.equal(init?.method, 'POST')

    return new Response(
      JSON.stringify({ html_url: 'https://github.com/acme/app/pull/9', number: 9, ...returned }),
      { status: 201 },
    )
  }
  const pull = await createPull({
    owner: 'acme',
    repo: 'app',
    expectedHead: sha,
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
        ...target,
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
        ...target,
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

test('a pull for another revision, branch, repository or base is never reused or recorded', async () => {
  for (const changed of [
    { head: { ...returned.head, sha: 'd'.repeat(40) } },
    { head: { ...returned.head, ref: 'other' } },
    { head: { ...returned.head, repo: { full_name: 'other/app' } } },
    { base: { ...returned.base, ref: 'develop' } },
    { base: undefined },
    { state: 'closed' },
  ]) {
    const pull = {
      ...returned,
      ...changed,
      number: 1,
      html_url: 'https://github.com/acme/app/pull/1',
    }
    const input = { owner: 'acme', repo: 'app', token: 'fixture', ...target }
    const rejected = (error: unknown) =>
      error instanceof GithubGitError && error.kind === 'rejected'

    await assert.rejects(
      findOpenPull({ ...input, fetchImpl: async () => Response.json([pull]) }),
      rejected,
    )
    await assert.rejects(
      createPull({
        ...input,
        head: target.branch,
        title: 'Test',
        body: '',
        fetchImpl: async (_url, init) =>
          Response.json(init?.method === 'POST' ? pull : { object: { sha } }),
      }),
      rejected,
    )
  }
})

test('a branch advancing before creation stops before the POST', async () => {
  let posts = 0

  await assert.rejects(
    createPull({
      owner: 'acme',
      repo: 'app',
      token: 'fixture',
      head: target.branch,
      expectedHead: sha,
      base: target.base,
      title: 'Test',
      body: '',
      fetchImpl: async (_url, init) => {
        if (init?.method === 'POST') posts++

        return Response.json({ object: { sha: 'e'.repeat(40) } })
      },
    }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'rejected',
  )
  assert.equal(posts, 0)
})

test('maps network failures and aborts', async () => {
  await assert.rejects(
    () =>
      findOpenPull({
        owner: 'acme',
        repo: 'app',
        ...target,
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
        ...target,
        token: 'ghs_secret_network',
        signal: controller.signal,
        fetchImpl: async () => {
          throw new TypeError('fetch failed')
        },
      }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'cancelled',
  )
})

test('creates a repository on an organization or on the user account', async () => {
  const calls: { url: string; method?: string; body?: unknown }[] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body)) as { name: string }

    calls.push({ url: String(input), method: init?.method, body })
    const owner = String(input).includes('/orgs/') ? 'acme' : 'ana'

    return new Response(
      JSON.stringify({
        full_name: `${owner}/${body.name}`,
        html_url: `https://github.com/${owner}/${body.name}`,
      }),
      { status: 201 },
    )
  }

  const org = await createRepository({
    owner: 'acme',
    repo: 'app',
    private: true,
    accountType: 'Organization',
    token: 'ghs_secret_network',
    fetchImpl,
  })

  assert.deepEqual(org, { fullName: 'acme/app', htmlUrl: 'https://github.com/acme/app' })
  assert.equal(calls[0].url, 'https://api.github.com/orgs/acme/repos')
  assert.equal(calls[0].method, 'POST')
  assert.deepEqual(calls[0].body, { name: 'app', private: true, auto_init: false })

  const user = await createRepository({
    owner: 'ana',
    repo: 'site',
    private: false,
    accountType: 'User',
    token: 'ghs_secret_network',
    fetchImpl,
  })

  assert.deepEqual(user, { fullName: 'ana/site', htmlUrl: 'https://github.com/ana/site' })
  assert.equal(calls[1].url, 'https://api.github.com/user/repos')
  assert.deepEqual(calls[1].body, { name: 'site', private: false, auto_init: false })
})

test('maps repository creation failures to auth and exists without leaking the answer', async () => {
  const base = {
    owner: 'acme',
    repo: 'app',
    private: true,
    accountType: 'Organization' as const,
    token: 'ghs_secret_network',
  }

  for (const status of [401, 403])
    await assert.rejects(
      () =>
        createRepository({
          ...base,
          fetchImpl: async () => new Response(`{"message":"bad ghs_secret_network"}`, { status }),
        }),
      (error: unknown) => {
        assert.ok(error instanceof GithubGitError)
        assert.equal(error.kind, 'auth')
        assert.equal(
          error.message,
          "Your GitHub account can't create repositories here. Create it on GitHub and use Clone by link.",
        )
        assert.ok(!error.message.includes('ghs_secret_network'))

        return true
      },
    )

  await assert.rejects(
    () =>
      createRepository({
        ...base,
        fetchImpl: async () => new Response('{"message":"name already exists"}', { status: 422 }),
      }),
    (error: unknown) => {
      assert.ok(error instanceof GithubGitError)
      assert.equal(error.kind, 'exists')
      assert.equal(error.message, 'A repository with this name already exists.')

      return true
    },
  )

  await assert.rejects(
    () =>
      createRepository({
        ...base,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ full_name: 'other/app', html_url: 'https://github.com/other/app' }),
            { status: 201 },
          ),
      }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'unknown',
  )
})
