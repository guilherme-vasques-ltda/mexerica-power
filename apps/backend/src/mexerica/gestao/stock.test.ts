// The stock's private entry without a database: who may ask, what is checked, what is recorded
// before a change, and that nothing about the buyer leaves.
import { describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'

import { KEY, NOW, OWNER_TOKEN, signedRequest } from './app-test-support'
import { createGestaoApp } from './app'
import { authorizeGestao } from './authorize'
import { NonceMemory } from './channel'
import { stockView } from './stock'

import type { GestaoAuditEntry } from './audit'
import type { GestaoRole } from './contract'
import type { StockDeps } from './stock'
import type { StockMachine, StockOrder } from '../cloud-stock/store'

const ID = '11111111-2222-4333-8444-555555555555'

function entry(role: GestaoRole, options: { recordFails?: boolean } = {}) {
  const records: GestaoAuditEntry[] = []
  const calls: string[] = []
  const called = <T>(name: string, value: T) => {
    calls.push(name)

    return Promise.resolve(value)
  }
  const stock: StockDeps = {
    list: () => called('list', { machines: [], orders: [] }),
    sales: () => Promise.resolve([]),
    eligible: () => Promise.resolve(new Set<string>()),
    add: () => called('add', ID),
    set: () => called('set', undefined),
  }
  const { app } = createGestaoApp({
    settings: () => ({ origin: 'https://panel.example.test', channelKeys: [KEY] }),
    authorize: (token, at) =>
      authorizeGestao(token, at, {
        findSession: () => Promise.resolve({ id: 's1', userId: 'u1', passkeyAt: NOW }),
        findOperator: () => Promise.resolve({ id: 'op-1', userId: 'u1', role }),
        touchSession: () => Promise.resolve({} as never),
      }),
    record: (record) => {
      if (options.recordFails) return Promise.reject(new Error('write concern timeout'))
      records.push(record)

      return Promise.resolve()
    },
    nonces: new NonceMemory(),
    claimNonce: () => Promise.resolve('claimed'),
    now: () => NOW,
    data: { stock },
  })
  const send = (path: string, body?: object) =>
    app.request(
      signedRequest(path, {
        session: OWNER_TOKEN,
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      }),
    )

  return { send, records, calls }
}

const added = { provider: 'provider-a', providerRef: 'contract-001', region: 'eu' }

describe('machine stock entry', () => {
  test('the read-only role reads and changes nothing, and each refusal is recorded', async () => {
    const { send, records, calls } = entry('viewer')

    for (const response of [
      await send('/v1/stock'),
      await send('/v1/stock/add', added),
      // A role sent by the panel is not a role.
      await send('/v1/stock/change', { id: ID, blocked: true, role: 'owner' }),
    ])
      expect(response.status).toBe(403)
    expect(calls).toEqual([])
    expect(records.map((r) => [r.action, r.outcome, r.reason])).toEqual([
      ['stock.list', 'refused', 'capability'],
      ['stock.add', 'refused', 'capability'],
      ['stock.change', 'refused', 'capability'],
    ])
  })

  test('a change is recorded with its machine, and does not run without the record', async () => {
    const owner = entry('owner')

    expect((await owner.send('/v1/stock/change', { id: ID, blocked: true })).status).toBe(200)
    expect(owner.records[0]).toMatchObject({
      action: 'stock.change',
      outcome: 'allowed',
      target: { kind: 'machine', id: ID },
    })
    const broken = entry('owner', { recordFails: true })

    expect((await broken.send('/v1/stock/change', { id: ID, blocked: true })).status).toBe(503)
    expect((await broken.send('/v1/stock/add', added)).status).toBe(503)
    expect(broken.calls).toEqual([])
  })

  test('an address, a credential-like reference or a change of another field is refused', async () => {
    const { send, calls } = entry('owner')

    for (const providerRef of ['203.0.113.7', 'vps.example.test', 'root@host', 'a b', 'x'])
      expect((await send('/v1/stock/add', { ...added, providerRef })).status).toBe(400)
    expect((await send('/v1/stock/add', { ...added, region: 'EU 1' })).status).toBe(400)
    expect((await send('/v1/stock/change', { id: 'x', blocked: true })).status).toBe(400)
    expect((await send('/v1/stock/change', { id: ID })).status).toBe(400)
    expect((await send('/v1/stock/change', { id: ID, blocked: 'yes' })).status).toBe(400)
    expect((await send('/v1/stock/change', { id: ID, orderId: 'o' })).status).toBe(400)
    expect(calls).toEqual([])
  })

  test('nothing about the buying team or person is in the answer', () => {
    const secret = randomBytes(12).toString('hex')
    const machine: StockMachine = {
      _id: ID,
      provider: 'provider-a',
      providerRef: 'contract-001',
      region: 'eu',
      generation: 1,
      verified: true,
      blocked: false,
      orderId: 'order-1',
      createdAt: NOW,
    }
    const order: StockOrder = {
      _id: 'order-1',
      teamId: `team-${secret}`,
      userId: `user-${secret}`,
      quote: {
        offerId: 'box-4x8-v1',
        version: 1,
        billingCountry: `country-${secret}`,
        currency: 'USD',
        amountMinor: 1,
        interval: 'month',
        planId: `plan-${secret}`,
        priceId: `price-${secret}`,
      },
      generation: 1,
      attemptKey: `key-${secret}`,
      machineId: ID,
      status: 'linked',
      deviceId: `device-${secret}`,
      createdAt: NOW,
      linkedAt: NOW,
    }
    const view = stockView({ machines: [machine], orders: [order] }, [], new Set(), NOW)

    expect(JSON.stringify(view)).not.toContain(secret)
    expect(view.machines[0]).toMatchObject({ state: 'linked', signal: 'never' })
    expect(view.orders[0]).toMatchObject({ payment: 'unknown', attention: null })
  })

  test('a released order comes from the sale, without its billing references or unknown text', () => {
    const sale = {
      orderId: 'order-2',
      machineId: ID,
      state: 'released' as const,
      payment: 'unknown' as const,
      blockedBy: 'text-from-somewhere',
      createdAt: NOW,
      checkoutOpenedAt: NOW,
      confirmedAt: null,
      closedAt: NOW,
      stripeCustomerId: 'customer-test',
    }
    const view = stockView({ machines: [], orders: [] }, [sale], new Set(), NOW)

    expect(view.orders).toMatchObject([
      { id: 'order-2', status: 'released', offerId: null, blockedBy: 'other', attention: null },
    ])
    expect(JSON.stringify(view)).not.toContain('customer-test')
  })
})
