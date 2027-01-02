import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import {
  canOpenDevice,
  listAccessibleDevices,
  requireDeviceAccess,
} from '@/lib/agent/devices/box-access'
import { deleteBox } from '@/lib/agent/devices/box-delete'
import { redeemDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { attachRuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { getAgentDevice, isActiveTeamMember } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { devices as vaultDevices, items as vaultItems } from '@/lib/vault'
import { createAgentDeviceRoutes } from '@/routes/agent/routes-devices'
import { liveDevice, stillSignedIn } from '@/routes/agent/router'
import { listComputerItems } from '@/routes/vault'

import { cloudCheckouts } from '../cloud-checkout/store'
import { SIGNAL_DOMAIN } from '../cloud-agent/contract'
import { issueEnrollment, renewMachine } from '../cloud-agent/enrollment'
import { createCloudAgentRoutes } from '../cloud-agent/routes'
import { agentMachines } from '../cloud-agent/store'
import { deliverRenewalAction } from '../cloud-commerce/renewal-delivery'
import { advanceCloudRenewal } from '../cloud-commerce/renewal-events'
import { eligibleMachines, registerMachine, renewGeneration } from '../cloud-stock/machines'
import { linkPaidOrder, reserveMachine } from '../cloud-stock/orders'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'
import { sandboxBinding } from '../sandbox/binding'

import { BINDING_DOMAIN } from './claim'
import { currentBinding, fenceState, provenDestination } from './current'
import { confirmIsolation, rotateIdentity, startRelocation } from './relocation'
import { applyRenewalAccess } from './renewal-access'

import type { RuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import type { StockQuote } from '../cloud-stock/commerce'
import type { RenewalCommand } from '../cloud-commerce/renewal-delivery'
import type { RenewalPorts } from '../cloud-commerce/renewal-events'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

// Everything here is synthetic: two teams of one person, two machines enrolled with keys made by
// the test, and a test agent in place of the computer's host. No AI or payment service is called.

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const originalLinodeKey = process.env.LINODE_BYOK_ENCRYPTION_KEY
let clock = Date.parse('2099-03-20T12:00:00Z')
const now = () => new Date(clock)
const later = (seconds: number) => {
  clock += seconds * 1000
}

const machineApp = new Hono()

machineApp.onError(errorHandler)
machineApp.route(
  '/',
  createCloudAgentRoutes({ observedAddress: (c) => c.req.header('x-test-address'), now }),
)

const responsible = new ObjectId()
const teamIds = [
  new ObjectId(),
  new ObjectId(),
  new ObjectId(),
  new ObjectId(),
  new ObjectId(),
] as const
const machineIds: string[] = []
const orderIds: string[] = []
const extraTeamIds: ObjectId[] = []
const vaultKey = `vault-${tag}`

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

function identity() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')

  return {
    address: `address-${randomBytes(4).toString('hex')}`,
    privateKey,
    publicKey: publicKey.export({ format: 'jwk' }).x!,
  }
}

type Identity = ReturnType<typeof identity>

function signed(machine: Identity, domain: string, body: string) {
  return {
    method: 'POST',
    body,
    headers: {
      'x-mexerica-machine-key': machine.publicKey,
      'x-mexerica-signature': sign(null, Buffer.from(domain + body), machine.privateKey).toString(
        'base64url',
      ),
      'x-test-address': machine.address,
    },
  }
}

async function report(machine: Identity) {
  later(1)
  const body = JSON.stringify({
    protocol: 1,
    agentVersion: '0.40.0',
    sentAt: clock,
    os: { id: 'ubuntu', version: '24.04' },
    arch: 'x86_64',
    vcpus: 4,
    memoryBytes: 8.2e9,
    diskFreeBytes: 90e9,
    rebootRequired: false,
  })

  expect((await machineApp.request('/signal', signed(machine, SIGNAL_DOMAIN, body))).status).toBe(
    200,
  )
}

async function ask(machine: Identity) {
  later(1)
  const body = JSON.stringify({ sentAt: clock })
  const request = signed(machine, BINDING_DOMAIN, body)
  const response = await machineApp.request('/binding', request)

  return {
    status: response.status,
    body: (await response.json()) as { token?: string; error?: { code: string } },
    replay: () => machineApp.request('/binding', request),
  }
}

const join = (token: string) =>
  redeemDeviceJoinToken(token, { label: 'ignored', platform: 'linux' })

/** The test agent: it answers each task and keeps what it was told, as one computer's disk. */
async function connect(userId: string, deviceId: string) {
  const disk: string[] = []
  const closed: number[] = []
  const tunnel: RuntimeTunnel = await attachRuntimeTunnel(
    userId,
    deviceId,
    {
      send: (frame) => {
        if (frame.t === 'open') tunnel.receive(JSON.stringify({ t: 'opened', s: frame.s }))
        if (frame.t === 'data') {
          disk.push(frame.d as string)
          tunnel.receive(
            JSON.stringify({ t: 'data', s: frame.s, d: `done by ${deviceId}: ${disk.length}` }),
          )
        }
      },
      close: (code) => closed.push(code),
    },
    {
      bus: tunnelBus(),
      presence: runtimePresenceStore(),
      isMember: isActiveTeamMember,
      canOpen: canOpenDevice,
      heartbeatMs: 60_000,
    },
  )

  tunnel.receive(
    JSON.stringify({
      t: 'status',
      status: { agents: { 'claude-code': { cli: { installed: true, loggedIn: true } } } },
    }),
  )
  await Bun.sleep(5)

  return { disk, closed, tunnel }
}

/** One task sent to the computer's agent in a team; the answer, or why there was none. */
function task(userId: string, deviceId: string, teamId: string, text: string): Promise<string> {
  const socket = new DeviceRuntimeSocket(
    {
      userId,
      actorId: userId,
      deviceId,
      teamId,
      purpose: 'transport',
      provider: 'claude-code',
    },
    { bus: tunnelBus(), presence: runtimePresenceStore() },
  )

  return new Promise((resolve) => {
    socket.addEventListener('open', () => socket.send(text))
    socket.addEventListener('message', (event) => {
      resolve(String(event.data))
      socket.close()
    })
    socket.addEventListener('close', (event) => resolve(`closed: ${event.reason ?? ''}`))
    void socket.connect()
  })
}

const operator = { id: new ObjectId().toHexString(), role: 'owner' as const }

/** A free machine of the stock, enrolled, verified and reporting. */
async function spare(name: string) {
  const machine = identity()
  const machineId = await registerMachine({ provider: tag, providerRef: name, region: 'eu' }, now())

  machineIds.push(machineId)
  await install(machineId, machine)

  return { machineId, machine }
}

async function install(machineId: string, machine: Identity) {
  const { code } = await issueEnrollment(machineId, now())
  const enrolled = await machineApp.request('/enroll', {
    method: 'POST',
    body: JSON.stringify({ code, publicKey: machine.publicKey }),
  })

  expect(enrolled.status).toBe(200)
  await report(machine)
  await stockMachines().updateOne({ _id: machineId }, { $set: { verified: true } })
}

const bearer = (credential: string) => `Bearer ${credential}`

const vaultList = async (credential: string) => {
  const c = {
    req: { header: () => bearer(credential) },
    json: (value: unknown) => value,
  } as unknown as Context

  return (await listComputerItems(c)) as unknown as { items: { item: string }[] }
}

/** A linked order, its enrolled machine and the computer joined with what the claim gave. */
async function sold(team: ObjectId) {
  const teamId = team.toHexString()
  const userId = responsible.toHexString()
  const { machineId, machine } = await spare(teamId)
  const reserved = await reserveMachine({ teamId, userId, attemptKey: 'a', quote }, now())

  orderIds.push(reserved._id)
  expect((await ask(machine)).body.error?.code).toBe('binding_unavailable')
  const period = { periodStart: now(), periodEnd: new Date(clock + 1_000_000) }
  const order = await linkPaidOrder(
    reserved._id,
    async () => ({ paid: true, granted: true, quote, ...period }),
    now(),
  )
  const cycle = { subscriptionId: `sub-${teamId}`, invoiceId: `inv-${teamId}`, ...period }

  await cloudCheckouts().insertOne({
    _id: order._id,
    teamId,
    attemptKey: 'a',
    machineId: order.machineId,
    generation: order.generation,
    quote,
    phase: 'linked',
    session: {
      checkoutId: 'checkout-test',
      url: 'https://example.test/checkout',
      stripeCustomerId: `customer-${teamId}`,
      openedAt: now(),
      expiresAt: period.periodEnd,
    },
    cycle,
    confirmedAt: now(),
    checkedAt: now(),
    createdAt: now(),
  })

  return { teamId, userId, machine, machineId, order, cycle }
}

async function delivered(team: ObjectId) {
  const sale = await sold(team)
  const claim = await ask(sale.machine)
  const joined = (await join(claim.body.token!))!

  return { ...sale, claim, joined }
}

type Delivered = Awaited<ReturnType<typeof delivered>>

describe.skipIf(!enabled)('a sold stock computer bound to its team', () => {
  let a: Delivered
  let b: Delivered
  let agentA: Awaited<ReturnType<typeof connect>>
  let agentB: Awaited<ReturnType<typeof connect>>

  beforeAll(async () => {
    process.env.LINODE_BYOK_ENCRYPTION_KEY ??= '88'.repeat(32)
    await connectDb()
    await Promise.all([stockMachines().deleteMany({}), stockOrders().deleteMany({})])
    await db()
      .collection('teams')
      .insertMany(
        teamIds.map((_id) => ({
          _id,
          name: 'Fictitious',
          ownerID: responsible,
          members: [{ userId: responsible, role: 'ADMINISTRATOR', joinedAt: now() }],
          createdAt: now(),
          updatedAt: now(),
        })),
      )
    a = await delivered(teamIds[0])
    b = await delivered(teamIds[1])
    agentA = await connect(a.userId, a.joined.deviceId)
    agentB = await connect(b.userId, b.joined.deviceId)
  })

  afterAll(async () => {
    agentA?.tunnel.closed()
    agentB?.tunnel.closed()
    await Promise.all([
      stockMachines().deleteMany({ _id: { $in: machineIds } }),
      stockOrders().deleteMany({ _id: { $in: orderIds } }),
      cloudCheckouts().deleteMany({ _id: { $in: orderIds } }),
      agentMachines().deleteMany({ _id: { $in: machineIds } }),
      db().collection('agent_devices').deleteMany({ userId: responsible.toHexString() }),
      db()
        .collection('teams')
        .deleteMany({ _id: { $in: [...teamIds, ...extraTeamIds] } }),
      vaultDevices().deleteMany({ _id: vaultKey }),
      vaultItems().deleteMany({ userId: responsible.toHexString() }),
    ])
    await closeDb()
    if (originalLinodeKey === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
    else process.env.LINODE_BYOK_ENCRYPTION_KEY = originalLinodeKey
  })

  test('each team has its own computer, key, credential and first task', async () => {
    expect(a.joined.box).toBe(true)
    expect(a.joined.deviceId).not.toBe(b.joined.deviceId)
    expect(a.joined.credential).not.toBe(b.joined.credential)
    expect(await join(a.claim.body.token!)).toBeNull()
    expect((await a.claim.replay()).status).toBe(409)
    expect(await task(a.userId, a.joined.deviceId, a.teamId, 'task of A')).toBe(
      `done by ${a.joined.deviceId}: 1`,
    )
    expect(await task(b.userId, b.joined.deviceId, b.teamId, 'task of B')).toBe(
      `done by ${b.joined.deviceId}: 1`,
    )
    expect(agentA.disk).toEqual(['task of A'])
    expect(agentB.disk).toEqual(['task of B'])
  })

  test('the same person cannot reach one team’s computer from the other', async () => {
    expect(await canOpenDevice(a.userId, a.joined.deviceId, a.userId, b.teamId)).toBe(false)
    expect(await task(a.userId, a.joined.deviceId, b.teamId, 'crossed')).toStartWith('closed')
    await expect(
      requireDeviceAccess(a.userId, b.teamId, a.joined.deviceId, 'use'),
    ).rejects.toMatchObject({ code: 'device_not_found' })
    expect(agentA.disk).toEqual(['task of A'])
  })

  test('a vault item shared with one computer is not listed to the other', async () => {
    await vaultDevices().insertOne({
      _id: vaultKey,
      userId: a.userId,
      state: 'enrolled',
      computer: { userId: a.userId, deviceId: a.joined.deviceId },
    } as never)
    await vaultItems().insertOne({
      userId: a.userId,
      name: 'fictitious-item',
      keys: [{ deviceId: vaultKey }],
    } as never)

    expect((await vaultList(a.joined.credential)).items.map((item) => item.item)).toEqual([
      'fictitious-item',
    ])
    expect((await vaultList(b.joined.credential)).items).toEqual([])
  })

  test('the generic delete and revoke never take a sold computer away', async () => {
    const app = new Hono<{ Variables: AuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('userId', a.userId)
      await next()
    })
    app.route('/', createAgentDeviceRoutes())
    const path = `/devices/${a.joined.deviceId}`
    const remove = (suffix: string) =>
      app.request(`${path}${suffix}?teamId=${a.teamId}`, { method: 'DELETE' })

    expect((await remove('/credential')).status).toBe(409)
    expect((await remove('/box')).status).toBeGreaterThanOrEqual(400)
    expect((await remove('')).status).toBe(400)
    await expect(deleteBox(a.userId, a.joined.deviceId)).rejects.toMatchObject({
      code: 'box_state',
    })
    expect(await liveDevice(bearer(a.joined.credential))).not.toBeNull()
    expect((await stockMachines().findOne({ _id: a.machineId }))?.orderId).toBe(a.order._id)
  })

  test('a lost join answer is asked again without a second device or two live credentials', async () => {
    const devices = () => db().collection('agent_devices').countDocuments({ userId: a.userId })
    const before = await devices()

    expect((await ask(a.machine)).body.error?.code).toBe('already_bound')
    agentA.tunnel.closed()
    await Bun.sleep(5)
    await report(a.machine)
    const first = await ask(a.machine)
    const second = await ask(a.machine)

    expect(await join(first.body.token!)).toBeNull()
    const again = (await join(second.body.token!))!

    expect(again.deviceId).toBe(a.joined.deviceId)
    await expect(liveDevice(bearer(a.joined.credential))).rejects.toMatchObject({ status: 401 })
    expect(await devices()).toBe(before)
    a.joined = again
    agentA = await connect(a.userId, again.deviceId)
  })

  test('a join token made before a change of install or use is refused when used', async () => {
    agentB.tunnel.closed()
    await Bun.sleep(5)
    await report(b.machine)
    const { token } = (await ask(b.machine)).body

    await stockOrders().updateOne(
      { _id: b.order._id },
      { $set: { access: { revision: 0, suspendedAt: now() } } },
    )
    const device = await getAgentDevice(b.userId, b.joined.deviceId)

    if (!device) throw new Error('no device')
    await expect(sandboxBinding(device, b.teamId)).rejects.toMatchObject({ status: 404 })
    expect(await join(token!)).toBeNull()
    await stockOrders().updateOne({ _id: b.order._id }, { $unset: { access: '' } })
    expect((await sandboxBinding(device, b.teamId))?.provider).toBe('stock')
    agentB = await connect(b.userId, b.joined.deviceId)
  })

  test('suspension and resume keep the same binding, through a lost acknowledgement', async () => {
    const at = (seconds: number) => new Date(a.cycle.periodEnd.getTime() + seconds * 1000)
    const next = {
      ...a.cycle,
      invoiceId: 'inv-next',
      periodStart: a.cycle.periodEnd,
      periodEnd: at(1_000),
    }
    const unconfirmed: RenewalPorts = { graceMs: 10_000, keepMs: 60_000, read: async () => null }
    const paid: RenewalPorts = {
      graceMs: 10_000,
      keepMs: 60_000,
      read: async () => ({
        cycle: next,
        stripe: {
          ...next,
          customerId: `customer-${a.teamId}`,
          orderId: a.order._id,
          quote,
          paidAt: at(12),
          amountPaidMinor: 1,
          settlement: 'paid',
          subscriptionActive: true,
        },
        autumn: {
          ...next,
          customerId: a.teamId,
          granted: true,
          version: quote.version,
          planId: quote.planId,
        },
      }),
    }
    const commands: RenewalCommand[] = []
    const apply = async (command: RenewalCommand) => {
      commands.push(command)
      await applyRenewalAccess(command, now())
    }
    const before = await stockOrders().findOne({ _id: a.order._id })

    clock = at(11).getTime()
    await advanceCloudRenewal(a.order._id, unconfirmed, now())
    await expect(
      deliverRenewalAction(
        a.order._id,
        async (command) => {
          await apply(command)
          throw new Error('acknowledgement lost')
        },
        now(),
        1_000,
      ),
    ).rejects.toThrow('acknowledgement lost')
    expect(agentA.closed).toEqual([4001])
    later(2)
    expect(await deliverRenewalAction(a.order._id, apply, now(), 1_000)).toBe(true)
    expect(commands.map((command) => command.kind)).toEqual(['suspend', 'suspend'])
    expect(commands[1]!.id).toBe(commands[0]!.id)

    await expect(liveDevice(bearer(a.joined.credential))).rejects.toMatchObject({ status: 423 })
    expect(await stillSignedIn(bearer(a.joined.credential))).toBe(true)
    expect(await canOpenDevice(a.userId, a.joined.deviceId, a.userId, a.teamId)).toBe(false)
    await report(a.machine)
    expect((await ask(a.machine)).status).toBe(409)
    expect(await task(b.userId, b.joined.deviceId, b.teamId, 'B goes on')).toStartWith('done by')

    clock = at(20).getTime()
    await report(a.machine)
    await advanceCloudRenewal(a.order._id, paid, now())
    expect(await deliverRenewalAction(a.order._id, apply, now(), 1_000)).toBe(true)
    expect(commands.at(-1)!.kind).toBe('resume')
    await expect(applyRenewalAccess(commands[0]!, now())).rejects.toMatchObject({
      code: 'action_superseded',
    })

    const after = await stockOrders().findOne({ _id: a.order._id })

    expect(after).toMatchObject({
      machineId: before!.machineId,
      deviceId: before!.deviceId,
      generation: before!.generation,
    })
    expect(after?.access?.suspendedAt).toBeUndefined()
    expect(await liveDevice(bearer(a.joined.credential))).not.toBeNull()
    agentA = await connect(a.userId, a.joined.deviceId)
    expect(await task(a.userId, a.joined.deviceId, a.teamId, 'after resume')).toStartWith('done by')
  })

  test('a linked machine past its provider term can bind, renew, and resume', async () => {
    const team = new ObjectId()

    extraTeamIds.push(team)
    await db()
      .collection('teams')
      .insertOne({
        _id: team,
        name: 'Fictitious',
        ownerID: responsible,
        members: [{ userId: responsible, role: 'ADMINISTRATOR', joinedAt: now() }],
        createdAt: now(),
        updatedAt: now(),
      })
    const c = await sold(team)

    await stockMachines().updateOne(
      { _id: c.machineId },
      {
        $set: {
          terms: {
            costMinor: 1,
            currency: 'usd',
            paidUntil: new Date('2099-03-19T00:00:00.000Z'),
          },
        },
      },
    )
    const claim = await ask(c.machine)

    expect(claim.status).toBe(200)
    expect(JSON.stringify(claim.body)).not.toContain(c.machine.address)
    expect(await join(claim.body.token!)).not.toBeNull()

    const at = (seconds: number) => new Date(c.cycle.periodEnd.getTime() + seconds * 1000)
    const unconfirmed: RenewalPorts = { graceMs: 10_000, keepMs: 60_000, read: async () => null }
    const apply = (command: RenewalCommand) => applyRenewalAccess(command, now())

    clock = at(11).getTime()
    expect(await advanceCloudRenewal(c.order._id, unconfirmed, now())).toBe(true)
    expect(await deliverRenewalAction(c.order._id, apply, now(), 1_000)).toBe(true)
    expect((await stockOrders().findOne({ _id: c.order._id }))?.access?.suspendedAt).toBeDefined()

    const next = {
      ...c.cycle,
      invoiceId: 'inv-next',
      periodStart: c.cycle.periodEnd,
      periodEnd: at(1_000),
    }
    const paid: RenewalPorts = {
      graceMs: 10_000,
      keepMs: 60_000,
      read: async () => ({
        cycle: next,
        stripe: {
          ...next,
          customerId: `customer-${c.teamId}`,
          orderId: c.order._id,
          quote,
          paidAt: at(12),
          amountPaidMinor: 1,
          settlement: 'paid',
          subscriptionActive: true,
        },
        autumn: {
          ...next,
          customerId: c.teamId,
          granted: true,
          version: quote.version,
          planId: quote.planId,
        },
      }),
    }

    clock = at(20).getTime()
    await report(c.machine)
    expect(await advanceCloudRenewal(c.order._id, paid, now())).toBe(true)
    expect(await deliverRenewalAction(c.order._id, apply, now(), 1_000)).toBe(true)
    expect((await stockOrders().findOne({ _id: c.order._id }))?.access?.suspendedAt).toBeUndefined()
  })

  test('a move to another machine needs proof and serves only one install', async () => {
    const c = await delivered(teamIds[2])
    const agent = await connect(c.userId, c.joined.deviceId)
    const destination = await spare('destination')
    const destinationPaidUntil = new Date(now().getTime() + 8 * 86_400_000)

    await stockMachines().updateOne(
      { _id: destination.machineId },
      { $set: { terms: { costMinor: 1, currency: 'usd', paidUntil: destinationPaidUntil } } },
    )
    const old = { machineId: c.machineId, generation: c.order.generation }
    const statement = { method: 'powered_off' as const, reference: 'ticket-1' }
    const target = {
      machineId: destination.machineId,
      generation: (await stockMachines().findOne({ _id: destination.machineId }))!.generation,
    }
    const move = { teamId: c.teamId, orderId: c.order._id, target, restoreId: 'restore-1' }

    await advanceCloudRenewal(
      c.order._id,
      { graceMs: 0, keepMs: 60_000, read: async () => null },
      now(),
    )
    await expect(
      startRelocation({ ...operator, role: 'viewer' }, move, now()),
    ).rejects.toMatchObject({ code: 'forbidden' })
    await startRelocation(operator, move, now())
    await startRelocation(operator, move, now())
    await expect(
      startRelocation(operator, { ...move, restoreId: 'conflicting-restore' }, now()),
    ).rejects.toMatchObject({ code: 'relocation_changed' })
    expect(await provenDestination(c.teamId, target, now())).toBe(true)
    expect(await provenDestination(a.teamId, target, now())).toBe(false)
    expect(agent.closed).toEqual([4003])
    await expect(liveDevice(bearer(c.joined.credential))).rejects.toMatchObject({ status: 401 })
    expect((await ask(c.machine)).status).toBe(401)
    expect((await ask(destination.machine)).status).toBe(409)
    expect((await stockMachines().findOne({ _id: destination.machineId }))?.orderId).toBe(
      c.order._id,
    )
    expect(await fenceState(c.teamId, old)).toBe('unconfirmed')
    await expect(rotateIdentity(operator, move, now())).rejects.toMatchObject({
      code: 'isolation_unproven',
    })
    await expect(
      confirmIsolation(operator, move, statement, async () => false, now()),
    ).rejects.toMatchObject({ code: 'isolation_unproven' })
    await confirmIsolation(
      operator,
      move,
      statement,
      async ({ source, evidence }) =>
        source.machineId === old.machineId &&
        source.generation === old.generation &&
        evidence.method === statement.method &&
        evidence.reference === statement.reference,
      now(),
    )
    expect(await fenceState(c.teamId, old)).toBe('stopped')
    later(2 * 86_400)
    expect(
      await stockMachines().findOne({ ...eligibleMachines(now()), _id: destination.machineId }),
    ).toBeNull()
    await report(destination.machine)
    await Promise.all([
      rotateIdentity(operator, move, now()),
      rotateIdentity(operator, move, now()),
    ])
    const moved = (await stockOrders().findOne({ _id: c.order._id }))!

    await rotateIdentity(operator, move, now())
    expect((await stockOrders().findOne({ _id: c.order._id }))?.deviceId).toBe(moved.deviceId)
    expect(moved.deviceId).not.toBe(c.joined.deviceId)
    expect((await getAgentDevice(c.userId, moved.deviceId!))?.box?.agentOnly).toBe(true)
    expect(
      (await listAccessibleDevices(c.userId, c.teamId)).map(({ deviceId }) => deviceId),
    ).toEqual([moved.deviceId!])
    expect(await getAgentDevice(c.userId, c.joined.deviceId)).toMatchObject({
      box: { retiredAt: expect.any(Date) },
    })
    expect(await currentBinding(c.teamId)).toEqual({
      machineId: destination.machineId,
      generation: moved.generation,
    })
    expect(await provenDestination(c.teamId, target, now())).toBe(true)
    expect(await fenceState(c.teamId, old)).toBe('stopped')
    const left = await stockMachines().findOne({ _id: c.machineId })

    expect(left).toMatchObject({ orderId: c.order._id, blocked: true })
    const joined = (await join((await ask(destination.machine)).body.token!))!

    expect(joined.deviceId).toBe(moved.deviceId!)
    expect((await liveDevice(bearer(joined.credential)))?.device.deviceId).toBe(moved.deviceId)

    // The renewal follows the order: the same subscription still suspends the new install.
    clock = c.cycle.periodEnd.getTime() + 1000
    const next = await connect(c.userId, joined.deviceId)

    expect(
      await advanceCloudRenewal(
        c.order._id,
        { graceMs: 0, keepMs: 60_000, read: async () => null },
        now(),
      ),
    ).toBe(true)
    expect(
      await deliverRenewalAction(
        c.order._id,
        async (command) => {
          await expect(
            applyRenewalAccess({ ...command, ...old, deviceId: c.joined.deviceId }, now()),
          ).rejects.toMatchObject({ code: 'action_superseded' })
          await applyRenewalAccess(command, now())
        },
        now(),
        1_000,
      ),
    ).toBe(true)
    expect(next.closed).toEqual([4001])
    await expect(liveDevice(bearer(joined.credential))).rejects.toMatchObject({ status: 423 })
  })

  test('a suspended computer reinstalled in place stays suspended, with a new device', async () => {
    const d = await delivered(teamIds[3])
    const statement = {
      method: 'wiped' as const,
      reference: 'ticket-2',
    }

    await stockOrders().updateOne(
      { _id: d.order._id },
      { $set: { access: { revision: 1, suspendedAt: now() } } },
    )
    const old = { machineId: d.machineId, generation: d.order.generation }
    const move = { orderId: d.order._id, teamId: d.teamId, target: old, restoreId: 'restore-2' }

    await expect(startRelocation(operator, move, now())).rejects.toMatchObject({
      code: 'machine_unavailable',
    })
    const reinstalled = identity()

    await install(d.machineId, reinstalled)
    move.target = {
      ...old,
      generation: (await stockMachines().findOne({ _id: d.machineId }))!.generation,
    }
    await startRelocation(operator, move, now())
    await expect(
      confirmIsolation(
        operator,
        move,
        { ...statement, method: 'powered_off' },
        async () => true,
        now(),
      ),
    ).rejects.toMatchObject({ code: 'isolation_unproven' })
    await confirmIsolation(operator, move, statement, async () => true, now())
    await rotateIdentity(operator, move, now())
    const moved = (await stockOrders().findOne({ _id: d.order._id }))!

    expect(moved.generation).toBeGreaterThan(d.order.generation)
    expect(moved.access?.suspendedAt).toBeDefined()
    expect((await ask(reinstalled)).status).toBe(409)
    expect((await ask(d.machine)).status).toBe(401)
    expect((await stockMachines().findOne({ _id: d.machineId }))?.orderId).toBe(d.order._id)
  })

  test('a reinstall ends the old credential, sessions and tokens, and frees nothing', async () => {
    await renewMachine(a.machineId, now())

    expect(agentA.closed).toEqual([4003])
    await expect(liveDevice(bearer(a.joined.credential))).rejects.toMatchObject({ status: 401 })
    expect(await stillSignedIn(bearer(a.joined.credential))).toBe(false)
    expect(await canOpenDevice(a.userId, a.joined.deviceId, a.userId, a.teamId)).toBe(false)
    expect((await ask(a.machine)).status).toBe(401)
    expect((await stockMachines().findOne({ _id: a.machineId }))?.orderId).toBe(a.order._id)
    expect(await task(b.userId, b.joined.deviceId, b.teamId, 'B still')).toStartWith('done by')
  })

  test('a new generation is refused even before anything revoked the credential', async () => {
    const machine = await stockMachines().findOne({ _id: b.machineId })

    await renewGeneration(b.machineId, machine!.generation, now())

    await expect(liveDevice(bearer(b.joined.credential))).rejects.toMatchObject({ status: 401 })
    expect(await task(b.userId, b.joined.deviceId, b.teamId, 'stale')).toStartWith('closed')
  })

  test('a changed destination generation stays held and cannot take over the order', async () => {
    const from = await delivered(teamIds[4])
    const destination = await spare('changed-destination')
    const { machineId } = destination
    const { generation } = (await stockMachines().findOne({ _id: machineId }))!
    const target = { machineId, generation }
    const move = { teamId: from.teamId, orderId: from.order._id, target, restoreId: 'changed' }

    await startRelocation(operator, move, now())
    await confirmIsolation(
      operator,
      move,
      { method: 'wiped', reference: 'fixture' },
      async () => true,
      now(),
    )
    await install(machineId, identity())
    expect(await provenDestination(from.teamId, target, now())).toBe(false)
    await expect(rotateIdentity(operator, move, now())).rejects.toMatchObject({
      code: 'machine_unavailable',
    })
    expect(await stockMachines().findOne({ _id: machineId })).toMatchObject({
      orderId: from.order._id,
      restoreId: 'changed',
    })
    expect(await currentBinding(from.teamId)).toEqual({
      machineId: from.machineId,
      generation: from.order.generation,
    })
  })
})
