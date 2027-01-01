// How the server will have to mount these routes, proved on the real app. Only this test does it.

import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { decryptLinodeToken } from '@/lib/byos/secrets'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { clientIp } from '@/lib/request-origin'
import { peerEnv, withClientIpSource } from '@/lib/test/client-peer'

import { registerMachine } from '../cloud-stock/machines'
import { stockMachines } from '../cloud-stock/store'

import { CLOUD_AGENT_PATH, SIGNAL_DOMAIN } from './contract'
import { issueEnrollment } from './enrollment'
import { createCloudAgentRoutes } from './routes'
import { agentMachines } from './store'

import type { ClientIpSource } from '@/config/core'

const tag = randomBytes(5).toString('hex')
const originalLinodeKey = process.env.LINODE_BYOK_ENCRYPTION_KEY

describe.skipIf(!process.env.TEST_MONGODB_URI)('the machine routes on the server app', () => {
  const app = new Hono()
  const logs: string[] = []
  let restoreLogs = () => {}

  beforeAll(async () => {
    process.env.LINODE_BYOK_ENCRYPTION_KEY ??= '55'.repeat(32)
    const log = spyOn(console, 'log').mockImplementation((...parts) => logs.push(parts.join(' ')))
    const warn = spyOn(console, 'warn').mockImplementation((...parts) => logs.push(parts.join(' ')))
    const error = spyOn(console, 'error').mockImplementation((...parts) =>
      logs.push(parts.join(' ')),
    )

    restoreLogs = () => {
      log.mockRestore()
      warn.mockRestore()
      error.mockRestore()
    }
    await connectDb()
    const { app: server } = await import('@/index-app')

    app.onError(errorHandler)
    app.route('/', server)
  }, 30_000)

  afterAll(async () => {
    const ids = (await stockMachines().find({ provider: tag }).toArray()).map((m) => m._id)

    await agentMachines().deleteMany({ _id: { $in: ids } })
    await stockMachines().deleteMany({ provider: tag })
    await closeDb()
    restoreLogs()
    if (originalLinodeKey === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
    else process.env.LINODE_BYOK_ENCRYPTION_KEY = originalLinodeKey
  })

  test('mounted, a machine needs no session and its address is never what it claims', async () => {
    expect(app.routes.filter((route) => route.path.startsWith(CLOUD_AGENT_PATH))).toEqual([])
    app.route(CLOUD_AGENT_PATH, createCloudAgentRoutes({ observedAddress: (c) => clientIp(c) }))
    const refused = await app.request(`${CLOUD_AGENT_PATH}/signal`, { method: 'POST' })

    expect(refused.status).toBe(401)
    const id = await registerMachine(
      { provider: tag, providerRef: 'mounted', region: 'eu' },
      new Date(),
    )
    const { code } = await issueEnrollment(id)
    const keys = generateKeyPairSync('ed25519')
    const publicKey = keys.publicKey.export({ format: 'jwk' }).x!
    const enrolled = await app.request(`${CLOUD_AGENT_PATH}/enroll`, {
      method: 'POST',
      body: JSON.stringify({ code, publicKey }),
    })

    expect(enrolled.status).toBe(200)
    let sentAt = Date.now()
    const report = async (
      source: ClientIpSource,
      peer: string,
      headers: Record<string, string>,
    ) => {
      sentAt += 1
      const body = JSON.stringify({
        protocol: 1,
        agentVersion: '0.40.0',
        sentAt,
        os: { id: 'ubuntu', version: '24.04' },
        arch: 'x86_64',
        vcpus: 4,
        memoryBytes: 8.2e9,
        diskFreeBytes: 90e9,
        rebootRequired: false,
      })
      const signature = sign(null, Buffer.from(SIGNAL_DOMAIN + body), keys.privateKey)
      const response = await withClientIpSource(source, () =>
        app.request(
          `${CLOUD_AGENT_PATH}/signal`,
          {
            method: 'POST',
            body,
            headers: {
              'x-mexerica-machine-key': publicKey,
              'x-mexerica-signature': signature.toString('base64url'),
              ...headers,
            },
          },
          peerEnv(peer),
        ),
      )

      expect(response.status).toBe(200)

      const answer = await response.json()

      expect(JSON.stringify(answer)).not.toContain('203.0.113.20')

      return (answer as { problems: string[] }).problems
    }
    const real = '203.0.113.20'
    const claimed = { 'X-Forwarded-For': '198.51.100.9', 'CF-Connecting-IP': '198.51.100.9' }

    expect(JSON.stringify(await enrolled.clone().json())).not.toContain(real)

    expect(await report({ kind: 'socket' }, real, {})).toEqual([])
    expect(await report({ kind: 'socket' }, real, claimed)).toEqual([])
    expect(
      await report({ kind: 'forwarded', hops: 1 }, '10.0.0.1', {
        'X-Forwarded-For': `198.51.100.9, ${real}`,
      }),
    ).toEqual([])
    expect(await report({ kind: 'cloudflare' }, '10.0.0.1', { 'CF-Connecting-IP': real })).toEqual(
      [],
    )
    // No trusted address is not a pass, and another one is not forgiven later.
    expect(await report({ kind: 'cloudflare' }, real, {})).toEqual(['egress_unknown'])
    expect(await report({ kind: 'socket' }, '203.0.113.99', {})).toEqual(['egress_changed'])
    expect(await report({ kind: 'socket' }, real, {})).toEqual(['egress_changed'])
    const saved = await agentMachines().findOne({ _id: id })

    expect(saved?.encryptedAddress).toBeDefined()
    expect(JSON.stringify(saved)).not.toContain(real)
    expect(decryptLinodeToken(saved!.encryptedAddress!)).toBe(real)
    expect(logs.join('\n')).not.toContain(real)
  })
})
