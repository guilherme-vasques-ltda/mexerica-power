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
import type { MachineTerms, StockMachine, StockOrder } from '../cloud-stock/store'

const ID = '11111111-2222-4333-8444-555555555555'

function entry(
  role: GestaoRole,
  options: {
    recordFails?: boolean
    moderationOperator?: string
    userId?: string
    address?: string | null
    machines?: StockMachine[]
  } = {},
) {
  const records: GestaoAuditEntry[] = []
  const calls: string[] = []
  const events: string[] = []
  const writes: unknown[] = []
  const called = <T>(name: string, value: T) => {
    calls.push(name)

    return Promise.resolve(value)
  }
  const stock: StockDeps = {
    list: () => called('list', { machines: options.machines ?? [], orders: [] }),
    sales: () => Promise.resolve([]),
    eligible: () => Promise.resolve(new Set<string>()),
    addresses: (ids) => Promise.resolve(new Set(ids)),
    address: () => {
      events.push('address')

      return called('address', options.address === undefined ? '203.0.113.22' : options.address)
    },
    add: (_operator, input) => {
      writes.push(input)

      return called('add', ID)
    },
    set: (_operator, _id, change) => {
      writes.push(change)

      return called('set', undefined)
    },
  }
  const { app } = createGestaoApp({
    settings: () => ({ origin: 'https://panel.example.test', channelKeys: [KEY] }),
    authorize: (token, at) =>
      authorizeGestao(token, at, {
        findSession: () =>
          Promise.resolve({ id: 's1', userId: options.userId ?? 'u1', passkeyAt: NOW }),
        findOperator: () =>
          Promise.resolve({
            id: 'op-1',
            userId: options.userId ?? 'u1',
            role,
          }),
        touchSession: () => Promise.resolve({} as never),
      }),
    record: (record) => {
      if (options.recordFails) return Promise.reject(new Error('write concern timeout'))
      records.push(record)
      events.push('record')

      return Promise.resolve()
    },
    nonces: new NonceMemory(),
    moderationOperator: () => options.moderationOperator,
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

  return { send, records, calls, events, writes }
}

const added = { provider: 'provider-a', providerRef: 'contract-001', region: 'eu' }

describe('machine stock entry', () => {
  test('the read-only role reads and changes nothing, and each refusal is recorded', async () => {
    const { send, records, calls } = entry('viewer')

    for (const response of [
      await send('/v1/stock'),
      await send('/v1/stock/add', added),
      await send('/v1/stock/address', { id: ID }),
      // A role sent by the panel is not a role.
      await send('/v1/stock/change', { id: ID, blocked: true, role: 'owner' }),
    ])
      expect(response.status).toBe(403)
    expect(calls).toEqual([])
    expect(records.map((r) => [r.action, r.outcome, r.reason])).toEqual([
      ['stock.list', 'refused', 'capability'],
      ['stock.add', 'refused', 'capability'],
      ['stock.address.read', 'refused', 'capability'],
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
    expect((await broken.send('/v1/stock/address', { id: ID })).status).toBe(503)
    expect(broken.calls).toEqual([])
  })

  test('terms and place are accepted together and partial or invalid terms are refused', async () => {
    const owner = entry('owner')
    const input = {
      ...added,
      place: { city: 'Fixture City', country: 'ZZ' },
      costMinor: 321,
      currency: 'brl',
      paidUntil: '2099-03-28',
    }

    expect((await owner.send('/v1/stock/add', input)).status).toBe(200)
    expect(owner.writes[0]).toMatchObject({
      place: input.place,
      terms: { costMinor: 321, currency: 'brl', paidUntil: new Date('2099-03-28T00:00:00.000Z') },
    })
    expect(
      (
        await owner.send('/v1/stock/change', {
          id: ID,
          costMinor: 432,
          currency: 'usd',
          paidUntil: '2099-04-01',
        })
      ).status,
    ).toBe(200)
    expect(owner.writes[1]).toMatchObject({
      terms: { costMinor: 432, currency: 'usd', paidUntil: new Date('2099-04-01T00:00:00.000Z') },
    })

    for (const invalid of [
      { costMinor: 1 },
      { costMinor: 0, currency: 'usd', paidUntil: '2099-04-01' },
      { costMinor: 1, currency: 'xxx', paidUntil: '2099-04-01' },
      { costMinor: 1, currency: 'usd', paidUntil: '2099-02-30' },
    ]) {
      const refused = await owner.send('/v1/stock/change', { id: ID, ...invalid })

      expect(refused.status).toBe(400)
      expect(await refused.json()).toEqual({ error: { code: 'invalid_terms' } })
    }
    expect(owner.writes).toHaveLength(2)
  })

  test('the address response is recorded first for its machine and only returned to the owner', async () => {
    const address = '203.0.113.23'
    const owner = entry('owner', { address })
    const response = await owner.send('/v1/stock/address', { id: ID })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: ID, address })
    expect(owner.records[0]).toMatchObject({
      action: 'stock.address.read',
      target: { kind: 'machine', id: ID },
      outcome: 'allowed',
    })
    expect(JSON.stringify(owner.records)).not.toContain(address)
    expect(owner.calls).toEqual(['address'])
    expect(owner.events).toEqual(['record', 'address'])
    const viewer = entry('viewer', { address })

    expect((await viewer.send('/v1/stock/address', { id: ID })).status).toBe(403)
    expect(viewer.calls).toEqual([])
  })

  test('an address that is unavailable returns the recorded unavailable response', async () => {
    const owner = entry('owner', { address: null })
    const response = await owner.send('/v1/stock/address', { id: ID })

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: { code: 'address_unavailable' } })
    expect(owner.events).toEqual(['record', 'address'])
  })

  test('the stock list exposes only address presence', async () => {
    const address = '203.0.113.24'
    const machine: StockMachine = {
      _id: ID,
      provider: 'provider-a',
      providerRef: 'contract-001',
      region: 'eu',
      generation: 1,
      verified: true,
      blocked: false,
      createdAt: NOW,
    }
    const owner = entry('owner', { address, machines: [machine] })
    const response = await owner.send('/v1/stock')
    const body = (await response.json()) as { machines: Record<string, unknown>[] }

    expect(body.machines[0]).toMatchObject({ hasAddress: true })
    expect(body.machines[0]).not.toHaveProperty('address')
    expect(JSON.stringify(body)).not.toContain(address)
  })

  test('restricted stock is visible only to the designated owner', async () => {
    const designated = entry('owner', { moderationOperator: 'u1' })
    const me = (await (await designated.send('/v1/me')).json()) as { capabilities: string[] }

    expect(me.capabilities).toContain('stock.read')
    expect(me.capabilities).toContain('stock.write')
    expect((await designated.send('/v1/stock/address', { id: ID })).status).toBe(200)

    const other = entry('owner', { moderationOperator: 'u-other' })
    const viewer = entry('viewer', { moderationOperator: 'u1' })

    expect((await other.send('/v1/stock/address', { id: ID })).status).toBe(404)
    expect((await viewer.send('/v1/stock/address', { id: ID })).status).toBe(404)
    expect(other.calls).toEqual([])
    expect(viewer.calls).toEqual([])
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

  test('the panel gets only address presence, terms, place, and the near-expiry state', () => {
    const machine: StockMachine = {
      _id: ID,
      provider: 'provider-a',
      providerRef: 'contract-001',
      region: 'eu',
      place: { city: 'Fixture City', country: 'ZZ' },
      terms: {
        costMinor: 321,
        currency: 'eur',
        paidUntil: new Date('2099-03-26T00:00:00.000Z'),
      } satisfies MachineTerms,
      generation: 1,
      verified: true,
      blocked: false,
      orderId: 'order-1',
      createdAt: NOW,
    }
    const view = stockView({ machines: [machine], orders: [] }, [], new Set(), NOW, new Set([ID]))

    expect(view).toMatchObject({ terms: true, offer: { lowStockAt: 2 } })
    expect(view.machines[0]).toMatchObject({
      place: machine.place,
      terms: { costMinor: 321, currency: 'eur', paidUntil: '2099-03-26' },
      hasAddress: true,
      state: 'expiring',
    })
    expect(JSON.stringify(view)).not.toContain('203.0.113.')
  })

  test('reserved and linked machines keep their state after contract expiry', () => {
    const expired = new Date('2099-03-19T00:00:00.000Z')
    const machines: StockMachine[] = [
      {
        _id: ID,
        provider: 'provider-a',
        providerRef: 'contract-reserved',
        region: 'eu',
        terms: { costMinor: 1, currency: 'usd', paidUntil: expired },
        generation: 1,
        verified: true,
        blocked: false,
        orderId: 'order-reserved',
        createdAt: NOW,
      },
      {
        _id: '22222222-2222-4222-8222-222222222222',
        provider: 'provider-a',
        providerRef: 'contract-linked',
        region: 'eu',
        terms: { costMinor: 1, currency: 'usd', paidUntil: expired },
        generation: 1,
        verified: true,
        blocked: false,
        orderId: 'order-linked',
        createdAt: NOW,
      },
      {
        _id: '33333333-3333-4333-8333-333333333333',
        provider: 'provider-a',
        providerRef: 'contract-free',
        region: 'eu',
        terms: { costMinor: 1, currency: 'usd', paidUntil: expired },
        generation: 1,
        verified: true,
        blocked: false,
        createdAt: NOW,
      },
    ]
    const quote = {
      offerId: 'box-4x8-v1',
      version: 1,
      billingCountry: 'ZZ',
      currency: 'USD',
      amountMinor: 1,
      interval: 'month' as const,
      planId: 'plan-test',
      priceId: 'price-test',
    }
    const orders: StockOrder[] = [
      {
        _id: 'order-reserved',
        teamId: 'team-reserved',
        userId: 'user-reserved',
        quote,
        attemptKey: 'attempt-reserved',
        machineId: ID,
        generation: 1,
        status: 'reserved',
        createdAt: NOW,
      },
      {
        _id: 'order-linked',
        teamId: 'team-linked',
        userId: 'user-linked',
        quote,
        attemptKey: 'attempt-linked',
        machineId: machines[1]!._id,
        generation: 1,
        status: 'linked',
        deviceId: 'device-linked',
        createdAt: NOW,
        linkedAt: NOW,
      },
    ]
    const view = stockView({ machines, orders }, [], new Set(), NOW)

    expect(view.machines.map((machine) => machine.state)).toEqual([
      'reserved',
      'linked',
      'expiring',
    ])
    expect(view.orders[0]).toMatchObject({ status: 'reserved', attention: 'machine' })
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
