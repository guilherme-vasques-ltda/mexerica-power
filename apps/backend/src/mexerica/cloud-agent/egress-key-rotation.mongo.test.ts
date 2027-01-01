import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { sealers } from '@/lib/byos/secrets'
import { closeDb, connectDb } from '@/lib/db'

import { registerMachine } from '../cloud-stock/machines'
import { stockMachines } from '../cloud-stock/store'

import { SIGNAL_DOMAIN } from './contract'
import { acceptSignal } from './signal'
import { agentMachines } from './store'

import type { KeyObject } from 'node:crypto'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const oldKey = '66'.repeat(32)
const newKey = '77'.repeat(32)
const original = {
  current: process.env.LINODE_BYOK_ENCRYPTION_KEY,
  previous: process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS,
  cloudflare: process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY,
}

function signed(publicKey: string, privateKey: KeyObject, at: number) {
  const body = JSON.stringify({
    protocol: 1,
    agentVersion: '0.40.0',
    os: { id: 'ubuntu', version: '24.04' },
    arch: 'x86_64',
    vcpus: 4,
    memoryBytes: 8_200_000_000,
    diskFreeBytes: 90_000_000_000,
    rebootRequired: false,
    sentAt: at,
  })
  const signature = sign(null, Buffer.from(SIGNAL_DOMAIN + body), privateKey).toString('base64url')

  return { publicKey, signature, body }
}

describe.skipIf(!enabled)('cloud-agent egress hash rotation', () => {
  let machineId: string
  let publicKey: string
  let privateKey: KeyObject

  beforeAll(async () => {
    process.env.LINODE_BYOK_ENCRYPTION_KEY = oldKey
    delete process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS
    delete process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY
    await connectDb()
    machineId = await registerMachine(
      { provider: `egress-rotation-${tag}`, providerRef: 'machine', region: 'eu' },
      new Date('2099-03-20T12:00:00Z'),
    )
    const keys = generateKeyPairSync('ed25519')

    publicKey = keys.publicKey.export({ format: 'jwk' }).x!
    privateKey = keys.privateKey

    await agentMachines().insertOne({
      _id: machineId,
      generation: 1,
      publicKey,
    })
    const now = new Date('2099-03-20T12:00:00Z')

    expect(
      await acceptSignal(signed(publicKey, privateKey, now.getTime()), '203.0.113.27', now),
    ).toEqual({ healthy: true, problems: [] })
  })

  afterAll(async () => {
    await Promise.all([
      agentMachines().deleteMany({ _id: machineId }),
      stockMachines().deleteMany({ provider: `egress-rotation-${tag}` }),
    ])
    await closeDb()
    if (original.current === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
    else process.env.LINODE_BYOK_ENCRYPTION_KEY = original.current
    if (original.previous === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS
    else process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS = original.previous
    if (original.cloudflare === undefined) delete process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY
    else process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY = original.cloudflare
  })

  test('accepts the previous-key hash and rewrites it with the current HMAC', async () => {
    const before = await agentMachines().findOne({ _id: machineId })
    const previousHash = before!.egressHash

    expect(previousHash).toBeDefined()
    expect(previousHash).not.toBe(createHash('sha256').update('203.0.113.27').digest('hex'))
    process.env.LINODE_BYOK_ENCRYPTION_KEY = newKey
    process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS = oldKey
    const now = new Date('2099-03-20T12:00:01Z')
    const result = await acceptSignal(
      signed(before!.publicKey!, privateKey, now.getTime()),
      '203.0.113.27',
      now,
    )

    expect(result).toEqual({ healthy: true, problems: [] })
    expect((await agentMachines().findOne({ _id: machineId }))?.egressHash).toBe(
      sealers.machineAddress.hmacs('cloud-agent-egress', '203.0.113.27')[0],
    )
  })

  test('a changed address keeps the hash it was first seen with', async () => {
    const before = (await agentMachines().findOne({ _id: machineId }))!.egressHash
    const now = new Date('2099-03-20T12:00:01.500Z')
    const result = await acceptSignal(
      signed(publicKey, privateKey, now.getTime()),
      '203.0.113.99',
      now,
    )

    expect(result.problems).toEqual(['egress_changed'])
    expect((await agentMachines().findOne({ _id: machineId }))?.egressHash).toBe(before)
    await agentMachines().updateOne({ _id: machineId }, { $unset: { quarantine: '' } })
  })

  test('migrates an existing plain address hash on the next valid signal', async () => {
    const plainHash = createHash('sha256').update('203.0.113.27').digest('hex')

    await agentMachines().updateOne({ _id: machineId }, { $set: { egressHash: plainHash } })
    const now = new Date('2099-03-20T12:00:02Z')
    const result = await acceptSignal(
      signed(publicKey, privateKey, now.getTime()),
      '203.0.113.27',
      now,
    )

    expect(result).toEqual({ healthy: true, problems: [] })
    expect((await agentMachines().findOne({ _id: machineId }))?.egressHash).toBe(
      sealers.machineAddress.hmacs('cloud-agent-egress', '203.0.113.27')[0],
    )
  })
})
