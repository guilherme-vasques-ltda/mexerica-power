import { describe, expect, test } from 'bun:test'

import { InboxError } from '../types'

import { fakeTask, ME } from './fake-asana.fixture'
import {
  APP,
  configure,
  START,
  access,
  asana,
  deps,
  list,
  titles,
  useFakeAsana,
} from './harness.fixture'
import { asanaProvider } from './provider'

useFakeAsana()

describe('broken answers and the request itself', () => {
  for (const [name, body] of [
    ['not JSON', '<html>erro</html>'],
    ['no data', '{}'],
  ] as const) {
    test(`${name} fails without Asana’s text`, async () => {
      asana.failures.set('/workspaces', { status: 200, body })
      const error = await list().catch((caught: unknown) => caught)

      expect(error).toBeInstanceOf(InboxError)
      expect((error as InboxError).kind).toBe('failed')
      expect((error as InboxError).message).toBe('Inbox source failed (failed)')
    })
  }

  test('a broken answer from one task keeps the others', async () => {
    asana.tasks.set('1', [fakeTask('11'), fakeTask('12')])
    asana.failures.set('/tasks/12/stories', { status: 200, body: 'quebrado' })
    const listing = await list()

    expect(titles(listing.items)).toEqual(['Tarefa 11'])
    expect(listing).toMatchObject({ coverage: 'partial', reason: 'unreachable' })
  })

  test('the host is fixed, redirects are refused and there is a time limit', async () => {
    await list()

    for (const { url, init } of asana.calls) {
      expect(url.origin).toBe('https://app.asana.com')
      expect(init.redirect).toBe('error')
      expect(init.signal).toBeInstanceOf(AbortSignal)
    }
  })

  test('a ref that is not two ids is refused before anything is asked', async () => {
    for (const ref of ['1:11/../../users', '1', '1:11:2', 'a:b']) {
      await expect(asanaProvider.context(access(), ref, deps)).rejects.toMatchObject({
        kind: 'access',
      })
    }
    expect(asana.calls).toEqual([])
  })
})

describe('signing in', () => {
  const redirectUri = 'https://api.example.test/mexerica/personal-inbox/oauth/callback'

  test('the source exists only with both variables', () => {
    expect(asanaProvider.available()).toBe(true)
    expect(asanaProvider.canReply()).toBe(true)
    for (const half of [{ clientId: APP.clientId }, { clientSecret: APP.clientSecret }, {}]) {
      configure(half)
      expect(asanaProvider.available()).toBe(false)
    }
  })

  test('asks only the read scopes until comments are allowed, with PKCE', () => {
    const url = new URL(
      asanaProvider.authorizeUrl({ redirectUri, state: 'estado', codeChallenge: 'desafio' }),
    )

    expect(`${url.origin}${url.pathname}`).toBe('https://app.asana.com/-/oauth_authorize')
    const allowing = { redirectUri, state: 'estado', codeChallenge: 'desafio', write: true }

    expect(new URL(asanaProvider.authorizeUrl(allowing)).searchParams.get('scope')).toEndWith(
      ' projects:read stories:write',
    )
    expect(url.searchParams.get('scope')).toBe(
      'users:read workspaces:read tasks:read stories:read projects:read',
    )
    expect(url.searchParams.get('code_challenge')).toBe('desafio')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('client_secret')).toBeNull()
  })

  test('one account covers the person’s workspaces', async () => {
    asana.workspaces.push({ gid: '2', name: 'Estúdio Exemplo' })
    const { identity, grant } = await asanaProvider.exchange(
      { code: 'código', redirectUri, verifier: 'verificador' },
      deps,
    )
    const sent = new URLSearchParams(asana.calls[0]!.init.body as string)

    expect(sent.get('code_verifier')).toBe('verificador')
    expect(identity).toEqual({
      externalUserId: ME,
      workspaceId: '',
      name: 'ana@example.test',
      person: 'Ana Exemplo',
      workspace: 'Oficina Exemplo, Estúdio Exemplo',
    })
    expect(grant).toMatchObject({ refreshToken: 'renovação', expiresAt: START + 3_600_000 })
  })

  test('a sign-in that cannot tell whose it is fails and revokes nothing', async () => {
    asana.failures.set('/users/me', { status: 500 })

    await expect(
      asanaProvider.exchange({ code: 'código', redirectUri, verifier: 'v' }, deps),
    ).rejects.toMatchObject({ kind: 'failed' })
    expect(asana.paths()).not.toContain('/-/oauth_revoke')
  })

  test('only invalid_grant ends the authorization', async () => {
    const grant = { accessToken: 'a', refreshToken: 'r', expiresAt: 0, scopes: [] }

    asana.failures.set('oauth_token', { status: 400, body: '{"error":"invalid_grant"}' })
    await expect(asanaProvider.refresh!(grant, deps)).rejects.toMatchObject({ kind: 'auth' })
    asana.failures.set('oauth_token', { status: 503, body: '{}' })
    await expect(asanaProvider.refresh!(grant, deps)).rejects.toMatchObject({ kind: 'failed' })
  })

  test('revoking sends the refresh token', async () => {
    const grant = { accessToken: 'a', refreshToken: 'r', expiresAt: 0, scopes: [] }

    expect(await asanaProvider.revoke(grant, deps)).toBe(true)
    expect(new URLSearchParams(asana.calls[0]!.init.body as string).get('token')).toBe('r')
  })
})
