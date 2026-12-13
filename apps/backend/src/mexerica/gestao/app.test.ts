import { describe, expect, test } from 'bun:test'

import { OPERATOR_PROOF_HEADER, SERVICE_PROOF_HEADER, createGestaoApp } from './app'
import { authorizeGestao } from './authorize'
import { GESTAO_CAPABILITIES, readGestaoMe } from './contract'
import { KEYS, NOW, SETTINGS, operatorProof, serviceProof } from './test-support'

import type { GestaoAuditEntry } from './audit'
import type { OperatorIdentity } from './access-proof'
import type { GestaoAccessSettings } from '@/config/mexerica-gestao'

const grants: Record<string, { id: string; role: 'owner' | 'viewer' }> = {
  'idp-owner': { id: 'op-owner', role: 'owner' },
}

function setup(
  options: {
    settings?: GestaoAccessSettings | null
    recordFails?: boolean
    perMinute?: number
    grantsNow?: typeof grants
  } = {},
) {
  const entries: GestaoAuditEntry[] = []
  const live = options.grantsNow ?? grants
  const app = createGestaoApp({
    settings: () => (options.settings === undefined ? SETTINGS : options.settings),
    authorize: (proofs, settings) =>
      authorizeGestao(proofs, settings, {
        keys: KEYS,
        now: NOW,
        findOperator: (identity: OperatorIdentity) =>
          Promise.resolve(live[identity.subject] ?? null),
      }),
    record: (entry) => {
      if (options.recordFails) return Promise.reject(new Error('write concern timeout'))
      entries.push(entry)

      return Promise.resolve()
    },
    now: () => NOW,
    perMinute: options.perMinute,
  })

  return { app, entries }
}

const headers = async (subject = 'idp-owner') => ({
  [SERVICE_PROOF_HEADER]: await serviceProof(),
  [OPERATOR_PROOF_HEADER]: await operatorProof(subject),
})

describe('the private entry', () => {
  test('an operator with a grant reads who they are, and the read is recorded first', async () => {
    const { app, entries } = setup()
    const response = await app.request('/v1/me', { headers: await headers() })
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('X-Request-Id')).toBe(entries[0]!.correlationId)
    expect(body).toEqual({
      contract: 'v1',
      operator: { id: 'op-owner', role: 'owner' },
      capabilities: [...GESTAO_CAPABILITIES],
    })
    expect(readGestaoMe(body).capabilities).toEqual([...GESTAO_CAPABILITIES])
    expect(entries).toEqual([
      expect.objectContaining({
        action: 'me.read',
        operatorId: 'op-owner',
        role: 'owner',
        outcome: 'allowed',
      }),
    ])
  })

  test('nothing is answered when the read cannot be recorded', async () => {
    const { app } = setup({ recordFails: true })
    const response = await app.request('/v1/me', { headers: await headers() })

    expect(response.status).toBe(503)
    expect(JSON.stringify(await response.json())).not.toContain('op-owner')
  })

  test('a person with no grant is refused, and the refusal is recorded without who they are', async () => {
    const { app, entries } = setup()
    const response = await app.request('/v1/me', { headers: await headers('idp-stranger') })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: { code: 'forbidden' } })
    expect(entries).toEqual([
      expect.objectContaining({ outcome: 'refused', reason: 'no-grant', operatorId: null }),
    ])
    expect(JSON.stringify(entries)).not.toContain('idp-stranger')
    expect(JSON.stringify(entries)).not.toContain('@')
  })

  test('a grant revoked between two requests ends access on the second', async () => {
    const live = { ...grants }
    const { app } = setup({ grantsNow: live })

    expect((await app.request('/v1/me', { headers: await headers() })).status).toBe(200)
    delete live['idp-owner']
    expect((await app.request('/v1/me', { headers: await headers() })).status).toBe(403)
  })

  test('a request that did not come through the Worker is refused', async () => {
    const { app } = setup()
    const direct = await app.request('/v1/me', {
      headers: { [OPERATOR_PROOF_HEADER]: await operatorProof('idp-owner') },
    })
    const operatorOnly = await app.request('/v1/me', {
      headers: { [SERVICE_PROOF_HEADER]: await operatorProof('idp-owner') },
    })

    expect(direct.status).toBe(403)
    expect(operatorOnly.status).toBe(403)
  })

  test('with the entry on but Access not configured, everything is refused', async () => {
    const { app } = setup({ settings: null })

    expect((await app.request('/v1/me', { headers: await headers() })).status).toBe(403)
  })

  test('only the closed list is served: other paths and methods are 404 before any check', async () => {
    const { app, entries } = setup()

    for (const [method, path] of [
      ['GET', '/v1/accounts'],
      ['POST', '/v1/me'],
      ['DELETE', '/v1/me'],
      ['GET', '/admin/session'],
    ] as const) {
      const response = await app.request(path, { method, headers: await headers() })

      expect(response.status).toBe(404)
    }
    expect(entries).toEqual([])
  })

  test('an operator past the limit gets 429, recorded', async () => {
    const { app, entries } = setup({ perMinute: 2 })
    const statuses = []

    for (let i = 0; i < 3; i++)
      statuses.push((await app.request('/v1/me', { headers: await headers() })).status)
    expect(statuses).toEqual([200, 200, 429])
    expect(entries.at(-1)).toMatchObject({ outcome: 'refused', reason: 'rate-limited' })
  })
})
