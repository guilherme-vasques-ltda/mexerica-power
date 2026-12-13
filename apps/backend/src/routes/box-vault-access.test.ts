import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { hashDeviceSecret } from '@/lib/agent/devices/join-tokens'
import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const ENTRY = '123e4567-e89b-42d3-a456-426614174000'
const DEVICE = 'box-fixture'
const RESTRICTED = 'nbx_restricted_fixture'
const LEGACY = 'nbx_legacy_fixture'
const PRIVATE = 'nbx_private_fixture'
const calls: string[] = []

const device: AgentDevice = {
  userId: OWNER,
  deviceId: DEVICE,
  label: 'Fixture computer',
  platform: 'linux',
  allowLocalExec: true,
  credentialIssuedAt: new Date(0),
  createdAt: new Date(0),
  updatedAt: new Date(0),
}
const box: AgentDeviceBox = { provider: 'instabox', teamId: 'team-fixture' }
const credentials = new Map<string, AgentDevice>([
  [
    hashDeviceSecret(RESTRICTED),
    { ...device, box: { ...box, credentialScope: 'engine-restricted' } },
  ],
  [hashDeviceSecret(LEGACY), { ...device, box }],
  [hashDeviceSecret(PRIVATE), device],
])

const recipient = 'recipient-fixture'
const owner = {
  _id: new ObjectId(OWNER),
  email: 'computer-owner@example.com',
  name: 'Fixture owner',
  createdAt: new Date(0),
}

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (filter: { credentialHash?: string; _id?: ObjectId }) => {
        if (name === 'agent_devices')
          return Promise.resolve(credentials.get(filter.credentialHash ?? '') ?? null)
        if (name === 'users') return Promise.resolve(owner._id.equals(filter._id) ? owner : null)

        calls.push(name)
        if (name === 'vault_devices') return Promise.resolve({ _id: recipient })
        if (name !== 'vault_items') return Promise.resolve(null)

        return Promise.resolve({
          name: 'mexerica-engine',
          ciphertext: 'fixture',
          keys: [{ deviceId: recipient, wrapped: 'fixture' }],
          updatedAt: new Date(0),
        })
      },
    }),
  }),
})

const { vaultRoutes } = await import('./vault')
const { createVaultEntryRoutes } = await import('@/mexerica/vault-entries/routes')
const { requireAuthOrDeviceCredential } = await import('./agent/router')
const tunnel = new Hono().use('*', requireAuthOrDeviceCredential())

tunnel.get('/devices/:deviceId/runtime-tunnel', (c) => c.body(null, 204))
const mounted = new Hono()
  .route('/vault', vaultRoutes)
  .route(
    '/mexerica-vault',
    createVaultEntryRoutes({
      settings: () => ({ enabled: true }),
      list: () => {
        calls.push('typed list')

        return Promise.resolve([])
      },
    }),
  )
  .route('/agent', tunnel)
  .onError(errorHandler)

beforeEach(() => {
  calls.length = 0
})

const request = (path: string, token = RESTRICTED, method = 'GET') =>
  mounted.request(path, { method, headers: { Authorization: `Bearer ${token}` } })
const item = `/vault/computer/items/mexerica-engine?user=${OWNER}`

test('a restricted Box cannot access the mounted classic Vault account routes', async () => {
  for (const [method, path] of [
    ['GET', '/vault/devices'],
    ['POST', '/vault/devices'],
    ['POST', `/vault/devices/${ENTRY}/approve`],
    ['PUT', `/vault/devices/${ENTRY}/computer`],
    ['DELETE', `/vault/devices/${ENTRY}`],
    ['GET', '/vault/items'],
    ['GET', '/vault/items/mexerica-engine'],
    ['PUT', '/vault/items/mexerica-engine'],
    ['DELETE', '/vault/items/mexerica-engine'],
    ['GET', `/vault/computers/${DEVICE}/items`],
  ] as const) {
    expect([method, path, (await request(path, RESTRICTED, method)).status]).toEqual([
      method,
      path,
      403,
    ])
  }
  expect(calls).toEqual([])
})

test('a restricted Box cannot read any item, list shares or enroll in the Vault', async () => {
  expect((await request(item)).status).toBe(403)
  expect((await request(`/vault/computer/items/other?user=${OWNER}`)).status).toBe(403)
  expect((await request('/vault/computer/items')).status).toBe(403)
  expect((await request('/vault/computer/devices', RESTRICTED, 'POST')).status).toBe(403)
  expect(calls).toEqual([])
})

test('a restricted Box cannot access the mounted typed Vault routes', async () => {
  for (const [method, path] of [
    ['GET', '/mexerica-vault/capabilities'],
    ['GET', '/mexerica-vault/entries'],
    ['GET', `/mexerica-vault/entries/${ENTRY}`],
    ['PUT', `/mexerica-vault/entries/${ENTRY}`],
    ['DELETE', `/mexerica-vault/entries/${ENTRY}?revision=1`],
  ] as const) {
    expect([method, path, (await request(path, RESTRICTED, method)).status]).toEqual([
      method,
      path,
      403,
    ])
  }
  expect(calls).toEqual([])
})

test('legacy Box and private computer still read their shared item; unknown credential gets 401', async () => {
  for (const token of [LEGACY, PRIVATE]) {
    expect((await request(item, token)).status).toBe(200)
    expect((await request('/vault/devices', token, 'POST')).status).toBe(401)
    expect((await request(`/mexerica-vault/entries/${ENTRY}`, token, 'DELETE')).status).toBe(401)
  }
  expect((await request(item, 'nbx_unknown_fixture')).status).toBe(401)
})

test('the restricted credential still opens only its own runtime tunnel', async () => {
  expect((await request(`/agent/devices/${DEVICE}/runtime-tunnel`)).status).toBe(204)
  expect((await request('/agent/devices/other-fixture/runtime-tunnel')).status).toBe(401)
  expect(
    (await request(`/agent/devices/${DEVICE}/runtime-tunnel`, 'nbx_unknown_fixture')).status,
  ).toBe(401)
})
