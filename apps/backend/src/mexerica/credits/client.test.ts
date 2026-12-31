import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as observability from '@/lib/observability'

import { check, settle } from './client'

import type { BillingFetch } from './client'

const token = 'billing-client-test-token'
const originalBillingUrl = config.box.billingUrl
const originalBillingToken = config.box.billingServiceToken

beforeEach(() => {
  config.box.billingUrl = 'https://billing.example.test///'
  config.box.billingServiceToken = token
})

afterEach(() => {
  config.box.billingUrl = originalBillingUrl
  config.box.billingServiceToken = originalBillingToken
})

describe('managed credits billing client', () => {
  test('does not request billing when no service is configured', async () => {
    config.box.billingUrl = ''
    let requests = 0
    const upstream: BillingFetch = async () => {
      requests++

      return new Response('{}')
    }

    expect(await check({ teamId: 'team-1', feature: 'meetings', payload: {}, upstream })).toEqual({
      status: 'not_enforced',
    })
    expect(
      await settle({
        teamId: 'team-1',
        feature: 'meetings',
        idempotencyKey: 'settlement-1',
        units: { seconds: 30 },
        attributes: {},
        upstream,
      }),
    ).toBe('pending')
    expect(requests).toBe(0)
  })

  test('checks allowed usage with the typed feature and existing request boundary', async () => {
    let requestUrl = ''
    let requestInit: RequestInit | undefined
    const upstream: BillingFetch = async (url, init) => {
      requestUrl = url instanceof Request ? url.url : url instanceof URL ? url.href : url
      requestInit = init

      return new Response(JSON.stringify({ allowed: true, maxDurationSeconds: 300 }), {
        status: 200,
      })
    }

    const result = await check({
      teamId: 'team 1',
      feature: 'meetings',
      payload: { userId: 'user-1', requestedSeconds: 600 },
      upstream,
    })

    expect(result).toEqual({
      status: 'allowed',
      payload: { allowed: true, maxDurationSeconds: 300 },
    })
    expect(requestUrl).toBe('https://billing.example.test/teams/team%201/tool-credits/check')
    expect(requestInit?.method).toBe('POST')
    expect(requestInit?.redirect).toBe('error')
    expect(new Headers(requestInit?.headers).get('authorization')).toBe(`Bearer ${token}`)
    expect(JSON.parse(requestInit?.body as string)).toEqual({
      feature: 'meetings',
      userId: 'user-1',
      requestedSeconds: 600,
    })
  })

  test('reports 402 and explicit denied answers as insufficient', async () => {
    const paymentRequired: BillingFetch = async () =>
      new Response(JSON.stringify({ message: 'Not enough credits' }), { status: 402 })
    const explicitDenied: BillingFetch = async () =>
      new Response(JSON.stringify({ allowed: false }), { status: 200 })

    expect(
      await check({
        teamId: 'team-1',
        feature: 'meetings',
        payload: {},
        upstream: paymentRequired,
      }),
    ).toEqual({ status: 'insufficient', message: 'Not enough credits' })
    expect(
      await check({ teamId: 'team-1', feature: 'meetings', payload: {}, upstream: explicitDenied }),
    ).toEqual({ status: 'insufficient' })
  })

  test('treats 5xx, timeout, and unreadable answers as unavailable', async () => {
    const serverError: BillingFetch = async () => new Response('{}', { status: 500 })
    const timeout: BillingFetch = async () => {
      throw new DOMException(`request timed out: ${token}`, 'TimeoutError')
    }
    const malformed: BillingFetch = async () => new Response('not-json', { status: 200 })

    for (const upstream of [serverError, timeout, malformed]) {
      expect(await check({ teamId: 'team-1', feature: 'meetings', payload: {}, upstream })).toEqual(
        {
          status: 'unavailable',
        },
      )
    }
  })

  test('sends duplicate settlement calls with the same key and counts idempotently', async () => {
    const requests: { init: RequestInit | undefined; payload: unknown }[] = []
    const upstream: BillingFetch = async (_url, init) => {
      requests.push({ init, payload: JSON.parse(init?.body as string) as unknown })

      return new Response('{}', { status: requests.length === 1 ? 200 : 409 })
    }
    const input = {
      teamId: 'team-1',
      feature: 'meetings' as const,
      idempotencyKey: 'meeting-bot:bot-1',
      units: { billableSeconds: 45 },
      attributes: { botId: 'bot-1' },
      upstream,
    }

    expect(await settle(input)).toBe('settled')
    expect(await settle(input)).toBe('settled')
    expect(requests).toHaveLength(2)
    expect(requests[0]?.payload).toEqual(requests[1]?.payload)
    expect(requests[0]?.payload).toEqual({
      botId: 'bot-1',
      billableSeconds: 45,
      idempotencyKey: 'meeting-bot:bot-1',
      feature: 'meetings',
    })
    expect(requests[0]?.init?.body).toBe(
      JSON.stringify({
        idempotencyKey: 'meeting-bot:bot-1',
        feature: 'meetings',
        botId: 'bot-1',
        billableSeconds: 45,
      }),
    )
    expect(new Headers(requests[0]?.init?.headers).get('idempotency-key')).toBe('meeting-bot:bot-1')
  })

  test('treats HTTP 409 as an already completed settlement', async () => {
    const upstream: BillingFetch = async () => new Response('{}', { status: 409 })

    expect(
      await settle({
        teamId: 'team-1',
        feature: 'meetings',
        idempotencyKey: 'settlement-1',
        units: { seconds: 1 },
        attributes: {},
        upstream,
      }),
    ).toBe('settled')
  })

  test('rejects redirects and does not follow them', async () => {
    let requests = 0
    let redirectMode = ''
    const upstream: BillingFetch = async (_url, init) => {
      requests++
      redirectMode = String(init?.redirect)

      return new Response(null, {
        status: 302,
        headers: { Location: 'https://redirect.example.test/collect' },
      })
    }

    expect(await check({ teamId: 'team-1', feature: 'meetings', payload: {}, upstream })).toEqual({
      status: 'unavailable',
    })
    expect(redirectMode).toBe('error')
    expect(requests).toBe(1)
  })

  test('does not expose the service token in errors or logs', async () => {
    const logSpy = spyOn(observability, 'logEvent')
    const upstream: BillingFetch = async () => {
      throw new Error(`upstream rejected with token ${token}`)
    }
    const result = await check({ teamId: 'team-1', feature: 'meetings', payload: {}, upstream })
    const settlement = await settle({
      teamId: 'team-1',
      feature: 'meetings',
      idempotencyKey: 'settlement-1',
      units: { seconds: 1 },
      attributes: {},
      upstream,
    })

    expect(result).toEqual({ status: 'unavailable' })
    expect(settlement).toBe('pending')
    expect(JSON.stringify({ result, settlement })).not.toContain(token)
    expect(logSpy).not.toHaveBeenCalled()
    logSpy.mockRestore()
  })

  test('does not return a billing message that contains the service token', async () => {
    const upstream: BillingFetch = async () =>
      new Response(JSON.stringify({ allowed: false, message: `token ${token}` }), { status: 402 })

    expect(await check({ teamId: 'team-1', feature: 'meetings', payload: {}, upstream })).toEqual({
      status: 'insufficient',
    })
  })
})
