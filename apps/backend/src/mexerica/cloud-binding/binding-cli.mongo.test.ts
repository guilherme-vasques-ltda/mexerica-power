import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join as joinPath } from 'node:path'

import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { liveDevice } from '@/routes/agent/router'
import { auth } from '@/routes/auth'

import { CLOUD_AGENT_PATH } from '../cloud-agent/contract'
import { issueEnrollment } from '../cloud-agent/enrollment'
import { createCloudAgentRoutes } from '../cloud-agent/routes'
import { agentMachines } from '../cloud-agent/store'
import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { linkPaidOrder, reserveMachine } from '../cloud-stock/orders'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'

import { BINDING_DOMAIN } from './claim'

import type { StockQuote } from '../cloud-stock/commerce'

const quote: StockQuote = {
  offerId: STOCK_OFFER.id,
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 1,
  interval: 'month',
  planId: 'plan-test',
  priceId: 'price-test',
}

type Joined = { deviceId: string; credential: string; box: boolean }

function cliClient(binary: string, dir: string, origin: string) {
  const run = (args: string[], input?: string) =>
    Bun.spawn([binary, 'machine', ...args], {
      env: { HOME: dir, MEXERICA_MACHINE_DIR: dir },
      stdin: input ? new Blob([input]) : 'ignore',
      stdout: 'ignore',
      stderr: 'ignore',
    }).exited

  return {
    async enroll(code: string) {
      expect(await run(['enroll', '--server', origin], `${code}\n`)).toBe(0)
      expect(await run(['bind'])).not.toBe(0)
    },
    async join(): Promise<Joined> {
      const attempts = await Promise.all([run(['bind']), run(['bind'])])

      expect(attempts.filter((exit) => exit === 0)).toHaveLength(1)
      const file = joinPath(dir, 'runtime', 'device-credential.json')
      const joined = JSON.parse(await readFile(file, 'utf8')) as Joined & { apiUrl: string }

      expect((await stat(file)).mode & 0o777).toBe(0o600)
      expect(joined.apiUrl).toBe(origin)
      expect(await run(['bind'])).not.toBe(0)

      return joined
    },
  }
}

function httpClient(origin: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const key = publicKey.export({ format: 'jwk' }).x!
  let sentAt = 0
  const post = (path: string, body: string, headers: Record<string, string> = {}) =>
    fetch(`${origin}${path}`, {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/json', ...headers },
    })
  const claim = () => {
    sentAt = Math.max(Date.now(), sentAt + 1)
    const body = JSON.stringify({ sentAt })
    const signature = sign(null, Buffer.from(BINDING_DOMAIN + body), privateKey).toString(
      'base64url',
    )

    return () =>
      post(`${CLOUD_AGENT_PATH}/binding`, body, {
        'x-mexerica-machine-key': key,
        'x-mexerica-signature': signature,
      })
  }

  return {
    async enroll(code: string) {
      const response = await post(
        `${CLOUD_AGENT_PATH}/enroll`,
        JSON.stringify({ code, publicKey: key }),
      )

      expect(response.status).toBe(200)
      expect((await claim()()).status).toBe(409)
    },
    async join(): Promise<Joined> {
      const request = claim()
      const responses = await Promise.all([request(), request()])

      expect(responses.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409])
      const { token } = (await responses.find(({ ok }) => ok)!.json()) as { token: string }
      const payload = JSON.stringify({ token, label: 'Fixture', platform: 'linux' })
      const joined = await post('/auth/devices/join', payload)

      expect(joined.status).toBe(201)
      expect((await post('/auth/devices/join', payload)).status).toBe(401)

      return (await joined.json()) as Joined
    },
  }
}

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'an enrolled machine claims and joins through the real routes',
  async () => {
    const app = new Hono()

    app.onError(errorHandler)
    app.route(CLOUD_AGENT_PATH, createCloudAgentRoutes({ observedAddress: () => undefined }))
    app.route('/auth', auth)
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: app.fetch })
    const dir = await mkdtemp(joinPath(tmpdir(), 'stock-binding-'))
    const responsible = new ObjectId()
    const team = new ObjectId()
    const userId = responsible.toHexString()
    const teamId = team.toHexString()
    const origin = server.url.origin
    const binary = process.env.TEST_CLOUD_CLI
    const machine = binary ? cliClient(binary, dir, origin) : httpClient(origin)

    await connectDb()
    let machineId: string | undefined

    try {
      await db()
        .collection('teams')
        .insertOne({
          _id: team,
          name: 'Fictitious',
          ownerID: responsible,
          members: [{ userId: responsible, role: 'ADMINISTRATOR', joinedAt: new Date() }],
          createdAt: new Date(),
          updatedAt: new Date(),
        })
      machineId = await registerMachine(
        { provider: 'fixture', providerRef: teamId, region: 'eu' },
        new Date(),
      )
      const { code, generation } = await issueEnrollment(machineId)

      await machine.enroll(code)
      const size = { vcpus: 4, memoryGb: 8, diskGb: 90 }

      await receiveSignal({ machineId, generation, healthy: true, size }, new Date())
      await stockMachines().updateOne({ _id: machineId }, { $set: { verified: true } })
      const order = await reserveMachine({ teamId, userId, attemptKey: 'cli', quote })
      const linked = await linkPaidOrder(order._id, async () => ({
        paid: true,
        granted: true,
        quote,
        periodStart: new Date(Date.now() - 60_000),
        periodEnd: new Date(Date.now() + 60_000),
      }))

      const joined = await machine.join()

      expect(joined.deviceId).toBe(linked.deviceId!)
      expect(joined.box).toBe(true)
      expect((await liveDevice(`Bearer ${joined.credential}`))?.device.box?.teamId).toBe(teamId)
    } finally {
      await server.stop(true)
      await Promise.all([
        db().collection('teams').deleteOne({ _id: team }),
        agentDevices().deleteMany({ userId }),
        stockOrders().deleteMany({ teamId }),
        ...(machineId
          ? [
              stockMachines().deleteOne({ _id: machineId }),
              agentMachines().deleteOne({ _id: machineId }),
            ]
          : []),
      ])
      await closeDb()
      await rm(dir, { recursive: true, force: true })
    }
  },
)
