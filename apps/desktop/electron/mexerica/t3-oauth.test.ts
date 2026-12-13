// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { get } from 'node:http'
import { afterEach, mock, test } from 'node:test'

import { t3OAuthCallback } from './t3-oauth-callback.ts'

const origin = 'https://prod-0123456789abcdef.t3coderelay.com'
const endpoint = `${origin}/mcp`
const nativeFetch = globalThis.fetch
let openBrowser: (url: string) => Promise<void> = async () => {}

mock.module('electron', {
  namedExports: { shell: { openExternal: (url: string) => openBrowser(url) } },
})
const { t3Authorize, t3OAuthEndpoint } = await import('./t3-oauth.ts')

afterEach(() => mock.restoreAll())

function metadata() {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/mcp/authorize`,
    token_endpoint: `${origin}/oauth/mcp/token`,
    registration_endpoint: `${origin}/oauth/mcp/register`,
    code_challenge_methods_supported: ['S256'],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    token_endpoint_auth_methods_supported: ['none'],
    authorization_response_iss_parameter_supported: true,
  }
}

function installFetch(
  change: (url: string, value: Record<string, unknown>) => unknown = (_url, value) => value,
) {
  const requests: { url: string; init?: RequestInit }[] = []

  mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)

    requests.push({ url, init })
    assert.equal(init?.redirect, 'error')
    assert.equal(init?.credentials, 'omit')
    const value = url.endsWith('/oauth-protected-resource/mcp')
      ? { resource: endpoint, authorization_servers: [origin] }
      : url.endsWith('/oauth-authorization-server')
        ? metadata()
        : url.endsWith('/register')
          ? { client_id: 'test-client', token_endpoint_auth_method: 'none' }
          : { access_token: 'test-bearer', token_type: 'Bearer' }

    return Response.json(change(url, value))
  })

  return requests
}

async function callbackTo(url: string, patch: Record<string, string> = {}) {
  const authorize = new URL(url)
  const callback = new URL(authorize.searchParams.get('redirect_uri')!)

  callback.search = new URLSearchParams({
    state: authorize.searchParams.get('state')!,
    code: 'test-code',
    iss: origin,
    ...patch,
  }).toString()

  return nativeFetch(callback)
}

test('rejects arbitrary URLs before any network or browser access', async () => {
  const requests = installFetch()

  for (const value of [
    'http://prod-x.t3coderelay.com/mcp',
    'https://evil.test/mcp',
    'https://a.b.t3coderelay.com/mcp',
    'https://t3coderelay.com/mcp',
    'https://a.t3coderelay.com.evil.test/mcp',
    'https://user@a.t3coderelay.com/mcp',
    'https://a.t3coderelay.com:444/mcp',
    `${endpoint}?`,
    `${endpoint}#`,
    `${origin}/oauth/mcp/authorize`,
    `${origin}/x/../mcp`,
  ]) {
    assert.throws(() => t3OAuthEndpoint(value))
    await assert.rejects(t3Authorize(value))
  }
  assert.equal(requests.length, 0)
})

test('uses fresh S256 PKCE, loopback callback, resource-bound exchange and one-use state', async () => {
  const requests = installFetch()
  let challenge = ''
  let redirect = ''
  let state = ''

  openBrowser = async (value) => {
    const url = new URL(value)

    assert.equal(url.origin, origin)
    assert.equal(url.pathname, '/oauth/mcp/authorize')
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(url.searchParams.get('resource'), endpoint)
    challenge = url.searchParams.get('code_challenge')!
    state = url.searchParams.get('state')!
    assert.equal(state.length, 43)
    redirect = url.searchParams.get('redirect_uri')!
    assert.match(redirect, /^http:\/\/127\.0\.0\.1:\d+\/callback$/)
    assert.equal((await callbackTo(value, { state: 'wrong' })).status, 400)
    assert.equal((await callbackTo(value)).status, 200)
    assert.equal((await callbackTo(value)).status, 400)
  }
  assert.equal(await t3Authorize(endpoint), 'test-bearer')
  const exchange = new URLSearchParams(String(requests.at(-1)?.init?.body))

  assert.equal(exchange.get('resource'), endpoint)
  assert.equal(exchange.get('redirect_uri'), redirect)
  assert.equal(exchange.get('code'), 'test-code')
  assert.equal(
    createHash('sha256').update(exchange.get('code_verifier')!).digest('base64url'),
    challenge,
  )
  assert.notEqual(exchange.get('code_verifier'), state)
  await assert.rejects(nativeFetch(redirect))
})

test('rejects metadata endpoint substitution and PKCE downgrade without opening browser', async () => {
  for (const patch of [
    { token_endpoint: 'https://evil.test/token' },
    { authorization_endpoint: 'http://127.0.0.1/authorize' },
    { registration_endpoint: 'https://other.t3coderelay.com/register' },
    { issuer: 'https://other.t3coderelay.com' },
    { code_challenge_methods_supported: ['plain'] },
  ]) {
    mock.restoreAll()
    installFetch((url, value) =>
      url.endsWith('/oauth-authorization-server') ? { ...value, ...patch } : value,
    )
    openBrowser = async () => assert.fail('must not open browser')
    await assert.rejects(t3Authorize(endpoint))
  }
})

test('sanitizes provider failures and cleans listener on browser failure', async () => {
  installFetch()
  let redirect = ''

  openBrowser = async (value) => {
    redirect = new URL(value).searchParams.get('redirect_uri')!
    throw new Error('secret-browser-details')
  }
  await assert.rejects(t3Authorize(endpoint), {
    message: 'T3 authorization failed or expired. Please try again.',
  })
  await assert.rejects(nativeFetch(redirect))
})

test('rejects issuer mixup, duplicate state, and provider denial', async () => {
  const denials: Record<string, string>[] = [
    { iss: 'https://evil.test' },
    { error: 'access_denied' },
  ]

  for (const patch of denials) {
    mock.restoreAll()
    installFetch()
    openBrowser = async (value) => {
      assert.equal((await callbackTo(value, patch)).status, 400)
    }
    await assert.rejects(t3Authorize(endpoint))
  }
  const listener = await t3OAuthCallback('expected', origin)

  try {
    assert.equal(
      (
        await nativeFetch(
          `${listener.redirectUri}?state=expected&state=expected&code=x&iss=${encodeURIComponent(origin)}`,
        )
      ).status,
      400,
    )
  } finally {
    listener.close()
  }
})

test('callback times out and can be closed', async () => {
  const listener = await t3OAuthCallback('expected', origin, 10)

  try {
    await assert.rejects(listener.code, /timed out/)
  } finally {
    listener.close()
  }
  await assert.rejects(nativeFetch(listener.redirectUri))
})

test('fetch redirect failures never expose their location or reach the browser', async () => {
  mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    assert.equal(init?.redirect, 'error')
    throw new Error('redirect to https://evil.test/?secret=value')
  })
  openBrowser = async () => assert.fail('must not open browser')
  await assert.rejects(t3Authorize(endpoint), {
    message: 'T3 authorization failed or expired. Please try again.',
  })
})

test('rejects invalid bearer responses and oversized metadata', async () => {
  for (const token of [
    { access_token: 'secret\r\nheader', token_type: 'Bearer' },
    { access_token: 'test-token', token_type: 'MAC' },
    { access_token: '', token_type: 'Bearer' },
  ]) {
    mock.restoreAll()
    installFetch((url, value) => (url.endsWith('/token') ? token : value))
    openBrowser = async (value) => {
      await callbackTo(value)
    }
    await assert.rejects(t3Authorize(endpoint))
  }
  mock.restoreAll()
  installFetch(() => ({ oversized: 'x'.repeat(65_536) }))
  openBrowser = async () => assert.fail('must not open browser')
  await assert.rejects(t3Authorize(endpoint))
})

test('rejects simultaneous authorization without disturbing the current flow', async () => {
  installFetch()
  openBrowser = async (value) => {
    await assert.rejects(t3Authorize(endpoint), /already in progress/)
    await callbackTo(value)
  }
  assert.equal(await t3Authorize(endpoint), 'test-bearer')
})

test('callback rejects wrong hosts, paths and methods', async () => {
  const listener = await t3OAuthCallback('expected', origin)
  const query = `?state=expected&code=x&iss=${encodeURIComponent(origin)}`

  try {
    assert.equal(
      (await nativeFetch(`${listener.redirectUri}${query}`, { method: 'POST' })).status,
      400,
    )
    assert.equal((await nativeFetch(`${listener.redirectUri}/wrong${query}`)).status, 400)
    const status = await new Promise<number | undefined>((resolve, reject) => {
      get(`${listener.redirectUri}${query}`, { headers: { Host: 'evil.test' } }, (response) => {
        response.resume()
        resolve(response.statusCode)
      }).on('error', reject)
    })

    assert.equal(status, 400)
  } finally {
    listener.close()
  }
})
