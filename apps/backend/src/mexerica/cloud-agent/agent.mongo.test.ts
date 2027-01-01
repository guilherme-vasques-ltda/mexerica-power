import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { sealers } from '@/lib/byos/secrets'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { eligibleMachines, registerMachine, renewGeneration } from '../cloud-stock/machines'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { SIGNAL_DOMAIN } from './contract'
import { machineAddress, machinesWithAddresses } from './address'
import { issueEnrollment, renewMachine } from './enrollment'
import { createCloudAgentRoutes } from './routes'
import { agentMachines } from './store'

const tag = randomBytes(5).toString('hex')
const originalLinodeKey = process.env.LINODE_BYOK_ENCRYPTION_KEY
let clock = Date.parse('2099-03-20T12:00:00Z')
const now = () => new Date(clock)
const app = new Hono()

app.onError(errorHandler)
app.route(
  '/',
  createCloudAgentRoutes({
    observedAddress: (c) => c.req.header('x-test-address'),
    now,
  }),
)

function agent(address = `address-${randomBytes(4).toString('hex')}`) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')

  return { address, privateKey, publicKey: publicKey.export({ format: 'jwk' }).x! }
}

type Agent = ReturnType<typeof agent>

const facts = {
  protocol: 1,
  agentVersion: '0.40.0',
  os: { id: 'ubuntu', version: '24.04' },
  arch: 'x86_64',
  vcpus: 4,
  memoryBytes: 8.2e9,
  diskFreeBytes: 90e9,
  rebootRequired: false,
}

const enroll = (code: string, machine: Agent) =>
  app.request('/enroll', {
    method: 'POST',
    body: JSON.stringify({ code, publicKey: machine.publicKey }),
  })

function signed(machine: Agent, extra: Record<string, unknown> = {}) {
  const body = JSON.stringify({ ...facts, sentAt: clock, ...extra })
  const signature = sign(null, Buffer.from(SIGNAL_DOMAIN + body), machine.privateKey)

  return {
    method: 'POST',
    body,
    headers: {
      'x-mexerica-machine-key': machine.publicKey,
      'x-mexerica-signature': signature.toString('base64url'),
      'x-test-address': machine.address,
    },
  }
}

async function report(machine: Agent, extra: Record<string, unknown> = {}) {
  clock += 1000
  const response = await app.request('/signal', signed(machine, extra))

  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

const add = (name: string) =>
  registerMachine({ provider: tag, providerRef: name, region: 'eu' }, now())
const stockMachine = async (id: string) => (await stockMachines().findOne({ _id: id }))!
const verify = (id: string) => stockMachines().updateOne({ _id: id }, { $set: { verified: true } })
const sellable = async (id: string) =>
  Boolean(await stockMachines().findOne({ ...eligibleMachines(now()), _id: id }))

async function installed(name: string, machine = agent()) {
  const id = await add(name)
  const { code } = await issueEnrollment(id, now())

  expect((await enroll(code, machine)).status).toBe(200)

  return { id, code, machine }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('stock machine enrollment and health', () => {
  beforeAll(async () => {
    process.env.LINODE_BYOK_ENCRYPTION_KEY ??= '66'.repeat(32)
    await connectDb()
  })

  afterAll(async () => {
    const ids = (await stockMachines().find({ provider: tag }).toArray()).map((m) => m._id)

    await agentMachines().deleteMany({ _id: { $in: ids } })
    await stockMachines().deleteMany({ provider: tag })
    await stockOrders().deleteMany({ machineId: { $in: ids } })
    await closeDb()
    if (originalLinodeKey === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
    else process.env.LINODE_BYOK_ENCRYPTION_KEY = originalLinodeKey
  })

  test('the code works for one key only, and the same key may retry', async () => {
    const { id, code, machine } = await installed('once')

    expect((await enroll(code, machine)).status).toBe(200)
    expect((await enroll(code, agent())).status).toBe(401)
    const record = await agentMachines().findOne({ _id: id })

    expect(JSON.stringify(record)).not.toContain(code)
    expect(JSON.stringify(record)).not.toContain(machine.address)
  })

  test('two keys racing for one code leave one winner', async () => {
    const id = await add('race')

    const { code } = await issueEnrollment(id, now())
    const answers = await Promise.all([enroll(code, agent()), enroll(code, agent())])

    expect(answers.map((answer) => answer.status).sort((a, b) => a - b)).toEqual([200, 401])
  })

  test('an expired, unknown or superseded code is refused', async () => {
    const id = await add('expiry')

    const first = await issueEnrollment(id, now())
    const second = await issueEnrollment(id, now())

    expect((await enroll(first.code, agent())).status).toBe(401)
    expect((await enroll('nbm_unknown', agent())).status).toBe(401)
    clock += 10 * 60_000
    expect((await enroll(second.code, agent())).status).toBe(401)
  })

  test('one key cannot speak for two machines', async () => {
    const { machine } = await installed('clone-a')
    const id = await add('clone-b')

    const { code } = await issueEnrollment(id, now())

    expect((await enroll(code, machine)).status).toBe(401)
  })

  test('a healthy report is sellable only once verified, and lost signal ends it', async () => {
    const { id, machine } = await installed('signal')
    const answer = await report(machine)

    expect(answer.body).toEqual({
      healthy: true,
      problems: [],
      intervalSeconds: 30,
    })
    expect(JSON.stringify(answer.body)).not.toContain(machine.address)
    const identity = await agentMachines().findOne({ _id: id })

    expect(identity?.encryptedAddress).toBeDefined()
    expect(JSON.stringify(identity)).not.toContain(machine.address)
    expect(sealers.machineAddress.open(identity!.encryptedAddress!)).toBe(machine.address)
    expect(sealers.machineAddress.open(sealers.linode.seal(machine.address))).toBe(machine.address)
    expect((await stockMachine(id)).size).toEqual({ vcpus: 4, memoryGb: 8, diskGb: 90 })
    expect(await sellable(id)).toBe(false)
    await verify(id)
    expect(await sellable(id)).toBe(true)
    clock += 90_001
    expect(await sellable(id)).toBe(false)
    await report(machine)
    expect(await sellable(id)).toBe(true)
  })

  test('a healthy signal still saves health when the optional address key is absent', async () => {
    const { id, machine } = await installed('without-address-key')
    const linodeKey = process.env.LINODE_BYOK_ENCRYPTION_KEY
    const cloudflareKey = process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY

    delete process.env.LINODE_BYOK_ENCRYPTION_KEY
    delete process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY
    try {
      const answer = await report(machine)

      expect(answer.status).toBe(200)
      expect((await stockMachine(id)).lastSignalAt).toEqual(now())
      expect((await agentMachines().findOne({ _id: id }))?.encryptedAddress).toBeUndefined()
      expect((await machinesWithAddresses([id])).has(id)).toBe(false)
    } finally {
      if (linodeKey === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
      else process.env.LINODE_BYOK_ENCRYPTION_KEY = linodeKey
      if (cloudflareKey === undefined) delete process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY
      else process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY = cloudflareKey
    }
  })

  test('an address that cannot be opened or is not an IP is unavailable', async () => {
    const invalid = await installed('non-ip-address', agent('not-an-ip'))

    await report(invalid.machine)
    expect(await machineAddress(invalid.id)).toBeNull()

    const sealed = await installed('unopenable-address', agent('203.0.113.27'))

    await report(sealed.machine)
    const saved = (await agentMachines().findOne({ _id: sealed.id }))!.encryptedAddress!

    await agentMachines().updateOne(
      { _id: sealed.id },
      { $set: { encryptedAddress: { ...saved, ciphertext: 'invalid' } } },
    )
    expect(await machineAddress(sealed.id)).toBeNull()
  })

  test.each([
    ['agent_version', { agentVersion: '0.39.9' }],
    ['agent_version', { protocol: 2 }],
    ['image', { os: { id: 'ubuntu', version: '20.04' } }],
    ['arch', { arch: 'riscv64' }],
    ['reboot_required', { rebootRequired: true }],
  ])('a report failing %s is not sellable', async (problem, extra) => {
    const { id, machine } = await installed(`bad-${randomBytes(3).toString('hex')}`)

    await verify(id)
    expect((await report(machine, extra)).body).toMatchObject({
      healthy: false,
      problems: [problem],
    })
    expect(await sellable(id)).toBe(false)
  })

  test('a report cannot be forged, replayed, sent late or name another machine', async () => {
    const { machine } = await installed('forged')
    const other = agent()
    const forged = signed({ ...machine, privateKey: other.privateKey })

    expect((await app.request('/signal', forged)).status).toBe(401)
    clock += 1000
    const request = signed(machine)

    expect((await app.request('/signal', request)).status).toBe(200)
    expect((await app.request('/signal', request)).status).toBe(409)
    expect((await report(machine, { sentAt: clock - 60_001 })).status).toBe(409)
    expect((await report(machine, { machineId: 'another-machine' })).status).toBe(400)
  })

  test('a shared or changed way out quarantines until a reinstall', async () => {
    const first = await installed('egress-a')
    const second = await installed('egress-b', agent(first.machine.address))

    await report(first.machine)
    expect((await report(second.machine)).body.problems).toEqual(['egress_shared'])
    expect((await report(first.machine)).body.problems).toEqual(['egress_shared'])

    const moving = await installed('egress-moving')
    const home = moving.machine.address

    await verify(moving.id)
    await report(moving.machine)
    moving.machine.address = `${home}-elsewhere`
    expect((await report(moving.machine)).body.problems).toEqual(['egress_changed'])
    moving.machine.address = home
    expect((await report(moving.machine)).body.problems).toEqual(['egress_changed'])
    expect(await sellable(moving.id)).toBe(false)

    const again = await issueEnrollment(moving.id, now())
    const reinstalled = agent()

    await enroll(again.code, reinstalled)
    expect((await report(reinstalled)).body.healthy).toBe(true)
  })

  test('a reinstall starts a new generation and silences the earlier install', async () => {
    const { id, machine } = await installed('reinstall')

    await report(machine)
    await verify(id)
    const before = (await stockMachine(id)).generation
    const again = await issueEnrollment(id, now())

    expect(again.generation).toBe(before + 1)
    expect((await agentMachines().findOne({ _id: id }))?.encryptedAddress).toBeUndefined()
    expect(await sellable(id)).toBe(false)
    expect((await report(machine)).status).toBe(401)
    const reinstalled = agent()

    expect((await enroll(again.code, reinstalled)).status).toBe(200)
    expect((await report(reinstalled)).status).toBe(200)
    expect((await report(machine)).status).toBe(401)
    expect(await sellable(id)).toBe(false)
  })

  test('a reinstall of a reserved machine keeps it held and out of the offer', async () => {
    const { id } = await installed('held')

    await stockMachines().updateOne({ _id: id }, { $set: { orderId: `order-${tag}` } })
    const again = await issueEnrollment(id, now())
    const reinstalled = agent()

    await enroll(again.code, reinstalled)
    await report(reinstalled)
    await verify(id)
    expect((await stockMachine(id)).orderId).toBe(`order-${tag}`)
    expect(await sellable(id)).toBe(false)
  })

  test('revoking, or a generation moved by the stock, ends the identity', async () => {
    const revoked = await installed('revoked')

    await renewMachine(revoked.id, now())
    expect((await report(revoked.machine)).status).toBe(401)

    const moved = await installed('moved')

    await renewGeneration(moved.id, (await stockMachine(moved.id)).generation, now())
    expect((await agentMachines().findOne({ _id: moved.id }))?.encryptedAddress).toBeUndefined()
    expect((await report(moved.machine)).status).toBe(401)
  })

  test('a report in flight during rotation cannot restore its address or identity', async () => {
    const { id, machine } = await installed('late-report')

    await report(machine)
    expect((await agentMachines().findOne({ _id: id }))?.encryptedAddress).toBeDefined()
    const generation = (await stockMachine(id)).generation
    const collection = agentMachines()
    const prototype = Object.getPrototypeOf(collection) as {
      updateOne: typeof collection.updateOne
    }
    const updateOne = prototype.updateOne
    let rotated = false

    prototype.updateOne = async function (
      this: typeof collection,
      ...args: Parameters<typeof collection.updateOne>
    ) {
      const filter = args[0] as { publicKey?: string }

      if (!rotated && filter.publicKey === machine.publicKey) {
        rotated = true
        await renewGeneration(id, generation, now())
      }

      return Reflect.apply(updateOne, this, args) as ReturnType<typeof collection.updateOne>
    } as typeof collection.updateOne
    let answer: Awaited<ReturnType<typeof report>>

    try {
      answer = await report(machine)
    } finally {
      prototype.updateOne = updateOne
    }

    const identity = await agentMachines().findOne({ _id: id })

    expect(rotated).toBe(true)
    expect(answer.status).toBe(409)
    expect(identity?.generation).toBe(generation)
    expect(identity?.publicKey).toBeUndefined()
    expect(identity?.egressHash).toBeUndefined()
    expect(identity?.encryptedAddress).toBeUndefined()
    expect(identity?.codeHash).toBeUndefined()
    expect(identity?.codeExpiresAt).toBeUndefined()
    expect((await stockMachine(id)).generation).toBe(generation + 1)
  })
})
