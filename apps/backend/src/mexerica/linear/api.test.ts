import { describe, expect, test } from 'bun:test'

import { LINEAR_API, LinearApiError, fetchViewer, linearQuery } from './api'
import { fakeLinear } from './linear.fixture'

describe('Linear GraphQL client', () => {
  test('a personal key goes raw in Authorization, on the fixed host, without redirects', async () => {
    const linear = fakeLinear()
    const ana = linear.addAccount('ana')

    const viewer = await fetchViewer({ kind: 'key', token: ana.token }, linear.fetch)

    expect(viewer.viewer.id).toBe('user-ana')
    expect(viewer.organization.name).toBe('Organizacao Exemplo')
    const call = linear.calls[0]!

    expect(call.url).toBe(LINEAR_API)
    expect(call.method).toBe('POST')
    expect(call.auth).toBe(ana.token)
    expect(call.auth).not.toStartWith('Bearer')
    expect(call.redirect).toBe('manual')
    expect(call.query).toContain('viewer')
    expect(call.query).toContain('organization')
  })

  test('an OAuth token goes as a bearer token', async () => {
    const linear = fakeLinear()
    const ana = linear.addAccount('ana', { kind: 'oauth' })

    await fetchViewer({ kind: 'oauth', token: ana.token }, linear.fetch)

    expect(linear.calls[0]!.auth).toBe(`Bearer ${ana.token}`)
  })

  test('401, 429 with Retry-After, GraphQL errors and empty data become LinearApiError', async () => {
    const linear = fakeLinear()
    const key = linear.addAccount('ana', { token: 'lin_api_SINTETICO_MUITO_SECRETA_123456' })

    await expect(
      fetchViewer({ kind: 'key', token: 'lin_api_SINTETICO_NAO_EXISTE_123456' }, linear.fetch),
    ).rejects.toMatchObject({ name: 'LinearApiError', status: 401 })
    key.rejectStatus = 429
    key.retryAfter = '30'
    await expect(
      fetchViewer({ kind: 'key', token: key.token }, linear.fetch),
    ).rejects.toMatchObject({ status: 429, retryAfter: 30 })
    key.rejectStatus = null
    key.retryAfter = null
    key.emptyViewer = true
    await expect(
      fetchViewer({ kind: 'key', token: key.token }, linear.fetch),
    ).rejects.toMatchObject({ status: 502 })
    linear.answerOnce(
      new Response(JSON.stringify({ errors: [{ message: 'field missing' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    await expect(
      fetchViewer({ kind: 'key', token: key.token }, linear.fetch),
    ).rejects.toBeInstanceOf(LinearApiError)
  })

  test('the token never appears in an error message', async () => {
    const linear = fakeLinear()
    const token = 'lin_api_SINTETICO_SEGREDO_NAO_VAZE_123456'
    const denied = linear.addAccount('bia', { token, rejectStatus: 401 })
    const unknown = 'lin_api_SINTETICO_NAO_CADASTRADA_999999'

    for (const used of [unknown, denied.token]) {
      try {
        await fetchViewer({ kind: 'key', token: used }, linear.fetch)
        throw new Error('expected a refusal')
      } catch (error) {
        expect(error).toBeInstanceOf(LinearApiError)
        expect(String(error)).not.toContain(used)
        expect((error as Error).message).not.toContain(used)
      }
    }
  })

  test('a redirect is not followed and a transport failure is a 502', async () => {
    const linear = fakeLinear()

    linear.answerOnce(
      new Response(null, { status: 302, headers: { location: 'https://evil.test' } }),
    )
    await expect(
      linearQuery(
        { kind: 'key', token: 'lin_api_SINTETICO_1234567890' },
        'query { viewer { id } }',
        undefined,
        {
          fetch: linear.fetch,
        },
      ),
    ).rejects.toMatchObject({ status: 302 })
    expect(linear.calls).toHaveLength(1)
    linear.failTransport(true)
    await expect(
      linearQuery(
        { kind: 'key', token: 'lin_api_SINTETICO_1234567890' },
        'query { viewer { id } }',
        undefined,
        {
          fetch: linear.fetch,
        },
      ),
    ).rejects.toMatchObject({ status: 502 })
  })
})
