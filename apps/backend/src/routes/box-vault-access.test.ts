import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { hashDeviceSecret } from '@/lib/agent/devices/join-tokens'
import { errorHandler } from '@/lib/errors'
import { useBoxInstaboxAccount } from '@/lib/test/doubles/box-instabox-account'
import { useDb } from '@/lib/test/doubles/db'
import { useInstaboxMachines } from '@/lib/test/doubles/instabox-machines'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const TEAM = '64b5f1c2e4b0a1d2c3e4f5a7'
const ENTRY = '123e4567-e89b-42d3-a456-426614174000'
const DEVICE = 'box-fixture'
const TRANSPORT_OWNER = '64b5f1c2e4b0a1d2c3e4f5a8'
const RESTRICTED = 'nbx_restricted_fixture'
const LEGACY = 'nbx_legacy_fixture'
const PRIVATE = 'nbx_private_fixture'
const HOST = `mxe_${'a'.repeat(43)}`
const INSTALLATION = 'fixture-engine-installation'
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
const box: AgentDeviceBox = { provider: 'instabox', teamId: TEAM }
const restricted: AgentDevice = {
  ...device,
  userId: TRANSPORT_OWNER,
  credentialHash: hashDeviceSecret(RESTRICTED),
  box: {
    ...box,
    createdBy: OWNER,
    sandboxId: 'fixture-machine',
    credentialScope: 'engine-restricted',
    engineHost: {
      credentialHash: hashDeviceSecret(HOST),
      ownerId: OWNER,
      installationId: INSTALLATION,
      active: true,
    },
  },
}
const credentials = new Map<string, AgentDevice>([
  [hashDeviceSecret(RESTRICTED), restricted],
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
const team = {
  _id: new ObjectId(TEAM),
  ownerID: owner._id,
  members: [{ userId: owner._id, role: 'MEMBER' }],
  createdAt: new Date(0),
}
let boxRecord: AgentDevice | null
let ownerPresent: boolean
let membershipPresent: boolean
let shared: boolean
let state: string
let duringStateRead: (() => void) | undefined

useBoxInstaboxAccount({ boxConnection: () => Promise.resolve({}) })
useInstaboxMachines({
  confirmEngineIsolation: () => {
    duringStateRead?.()

    return Promise.resolve(state === 'running')
  },
})

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (filter: {
        credentialHash?: string
        'box.engineHost.credentialHash'?: string
        _id?: ObjectId
        userId?: string
        name?: string
        state?: string
        'computer.userId'?: string
        'computer.deviceId'?: string
        'keys.deviceId'?: string
      }) => {
        if (name === 'agent_devices') {
          if (filter['box.engineHost.credentialHash'])
            return Promise.resolve(
              boxRecord?.box?.engineHost?.credentialHash === filter['box.engineHost.credentialHash']
                ? boxRecord
                : null,
            )

          return Promise.resolve(credentials.get(filter.credentialHash ?? '') ?? null)
        }
        if (name === 'users')
          return Promise.resolve(ownerPresent && owner._id.equals(filter._id) ? owner : null)
        if (name === 'teams')
          return Promise.resolve(membershipPresent && team._id.equals(filter._id) ? team : null)

        calls.push(name)
        if (filter.userId !== OWNER) return Promise.resolve(null)
        if (name === 'vault_devices')
          return Promise.resolve(
            filter.state === 'enrolled' &&
              filter['computer.deviceId'] === DEVICE &&
              (filter['computer.userId'] === OWNER || filter['computer.userId'] === TRANSPORT_OWNER)
              ? { _id: recipient }
              : null,
          )
        if (
          !shared ||
          name !== 'vault_items' ||
          filter.name !== 'mexerica-engine' ||
          filter['keys.deviceId'] !== recipient
        )
          return Promise.resolve(null)

        return Promise.resolve({
          name: 'mexerica-engine',
          ciphertext: 'fixture',
          keys: [
            { deviceId: recipient, wrapped: 'fixture' },
            { deviceId: 'other-recipient', wrapped: 'other-envelope' },
          ],
          updatedAt: new Date(0),
        })
      },
    }),
  }),
})

const { vaultRoutes } = await import('./vault')
const { createVaultEntryRoutes } = await import('@/mexerica/vault-entries/routes')
const { authenticateEngineHost, createEngineHostCredential } =
  await import('@/mexerica/engine/box-host-auth')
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
  boxRecord = structuredClone(restricted)
  ownerPresent = true
  membershipPresent = true
  shared = true
  state = 'running'
  duringStateRead = undefined
})

const request = (path: string, token = RESTRICTED, method = 'GET') =>
  mounted.request(path, { method, headers: { Authorization: `Bearer ${token}` } })
const item = `/vault/computer/items/mexerica-engine?user=${OWNER}`

test('neither Box credential enters the Vault restart flow', async () => {
  for (const token of [RESTRICTED, HOST]) {
    for (const path of ['/notice', '/challenge', '/challenge/answer', '/challenge/email-code', ''])
      expect(
        (await request(`/vault/restart${path}`, token, path === '/notice' ? 'GET' : 'POST')).status,
      ).toBe(403)
  }
  expect(calls).toEqual([])
})

test('a restricted Box cannot access the mounted classic Vault account routes', async () => {
  for (const [method, path] of [
    ['GET', '/vault/devices'],
    ['POST', '/vault/devices'],
    ['POST', `/vault/devices/${ENTRY}/approve`],
    ['POST', `/vault/devices/${ENTRY}/challenge`],
    ['POST', '/vault/devices/proof'],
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

test('the engine host reads only the shared ciphertext and its own envelope', async () => {
  const response = await request(item, HOST)

  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toMatchObject({
    deviceId: recipient,
    item: { name: 'mexerica-engine', ciphertext: 'fixture', keys: [{ deviceId: recipient }] },
  })
  expect(calls).toEqual(['vault_devices', 'vault_items'])
  shared = false
  expect((await request(item, HOST)).status).toBe(404)
})

test('the valid engine host bearer has no other Vault access or enrollment', async () => {
  for (const [method, path] of [
    ['GET', `/vault/computer/items/other?user=${OWNER}`],
    ['GET', `/vault/computer/items/mexerica-engine?user=${TRANSPORT_OWNER}`],
    ['GET', `${item}&user=${TRANSPORT_OWNER}`],
    ['HEAD', item],
    ['POST', '/vault/computer/devices'],
    ['GET', '/vault/computer/items'],
    ['GET', '/vault/items'],
    ['GET', '/vault/items/mexerica-engine'],
    ['PUT', '/vault/items/mexerica-engine'],
    ['DELETE', '/vault/items/mexerica-engine'],
    ['POST', '/vault/devices'],
    ['POST', `/vault/devices/${ENTRY}/challenge`],
    ['POST', '/vault/devices/proof'],
    ['PUT', `/vault/devices/${ENTRY}/computer`],
    ['DELETE', `/vault/devices/${ENTRY}`],
    ['GET', '/mexerica-vault/capabilities'],
    ['GET', '/mexerica-vault/entries'],
    ['GET', `/mexerica-vault/entries/${ENTRY}`],
    ['PUT', `/mexerica-vault/entries/${ENTRY}`],
    ['DELETE', `/mexerica-vault/entries/${ENTRY}`],
  ] as const) {
    expect([method, path, (await request(path, HOST, method)).status]).toEqual([method, path, 403])
  }
  expect((await request(`/agent/devices/${DEVICE}/runtime-tunnel`, HOST)).status).toBe(204)
  expect((await request('/agent/devices/other-fixture/runtime-tunnel', HOST)).status).toBe(401)
  expect(calls).toEqual([])
})

test('an unrecognized, paused, revoked or unbound engine host cannot reach the Vault', async () => {
  for (const token of ['mxe_invalid', `mxe_${'z'.repeat(43)}`]) {
    expect((await request(item, token)).status).toBe(401)
    expect((await request('/mexerica-vault/entries', token)).status).toBe(401)
  }
  for (const revoke of [
    () => {
      boxRecord = null
    },
    () => {
      state = 'paused'
    },
    () => {
      state = 'starting'
    },
    () => {
      ownerPresent = false
    },
    () => {
      membershipPresent = false
    },
    () => {
      boxRecord!.box!.engineHost!.active = false
    },
    () => {
      boxRecord!.box!.engineHost!.installationId = ''
    },
    () => {
      boxRecord!.box!.createdBy = TRANSPORT_OWNER
    },
    () => {
      delete boxRecord!.box!.credentialScope
    },
    () => {
      delete boxRecord!.credentialHash
    },
    () => {
      duringStateRead = () => {
        boxRecord = null
      }
    },
  ]) {
    revoke()
    expect((await request(item, HOST)).status).toBe(401)
    boxRecord = structuredClone(restricted)
    ownerPresent = true
    membershipPresent = true
    state = 'running'
    duringStateRead = undefined
  }
  expect(calls).toEqual([])
})

test('engine host credentials can be issued separately and authenticate the expected channel binding', async () => {
  const first = createEngineHostCredential()
  const second = createEngineHostCredential()

  expect(first.credential).toMatch(/^mxe_[A-Za-z0-9_-]{43}$/)
  expect(first.credentialHash).toBe(hashDeviceSecret(first.credential))
  expect(first.credentialHash).not.toBe(second.credentialHash)
  await expect(
    authenticateEngineHost(`Bearer ${HOST}`, {
      teamId: TEAM,
      deviceId: DEVICE,
      installationId: INSTALLATION,
      ownerId: OWNER,
    }),
  ).resolves.toEqual({
    computer: { userId: TRANSPORT_OWNER, deviceId: DEVICE },
    ownerId: OWNER,
    teamId: TEAM,
    installationId: INSTALLATION,
  })
  for (const expected of [
    { teamId: TRANSPORT_OWNER },
    { ownerId: TRANSPORT_OWNER },
    { deviceId: 'other-device' },
    { installationId: 'retired-installation' },
  ]) {
    await expect(authenticateEngineHost(`Bearer ${HOST}`, expected)).rejects.toMatchObject({
      status: 401,
    })
  }
})
