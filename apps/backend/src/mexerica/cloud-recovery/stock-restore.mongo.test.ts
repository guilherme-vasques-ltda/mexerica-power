import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { appendFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ObjectId } from 'mongodb'

import { redeemDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { agentDevices, getAgentDevice } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'

import { issueEnrollment, redeemEnrollment } from '../cloud-agent/enrollment'
import { agentMachines } from '../cloud-agent/store'
import { BINDING_DOMAIN, claimBinding } from '../cloud-binding/claim'
import { currentBinding } from '../cloud-binding/current'
import { stockDenial } from '../cloud-binding/gate'
import { receiveSignal, registerMachine, renewGeneration } from '../cloud-stock/machines'
import { linkPaidOrder, reserveMachine, teamOrder } from '../cloud-stock/orders'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'
import { gestaoAudit } from '../gestao/audit'

import { backupTeam } from './backup'
import { simulation } from './recovery-test-support'
import { restoreStockTeam } from './stock-restore'
import { CLOUD_RECOVERY_STATE, recoveryState } from './store'

import type { StockQuote } from '../cloud-stock/commerce'

const tag = randomUUID()
const actorId = new ObjectId()
const userId = actorId.toHexString()
const operator = { id: new ObjectId().toHexString(), role: 'owner' as const }
const teams: ObjectId[] = []
const machines: string[] = []
const quote: StockQuote = {
  offerId: STOCK_OFFER.id,
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 1,
  interval: 'month',
  planId: 'test-plan',
  priceId: 'test-price',
}
let scratch: string
let clock = Date.now()
const now = () => new Date(clock)

async function install(machineId: string) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const key = publicKey.export({ format: 'jwk' }).x!
  const { code, generation } = await issueEnrollment(machineId, now())

  expect(await redeemEnrollment({ code, publicKey: key }, now())).not.toBeNull()
  await receiveSignal({ machineId, generation, healthy: true, size: STOCK_OFFER }, now())
  await stockMachines().updateOne({ _id: machineId, generation }, { $set: { verified: true } })

  return {
    install: { machineId, generation },
    async join() {
      clock += 1
      const body = JSON.stringify({ sentAt: clock })
      const signature = sign(null, Buffer.from(BINDING_DOMAIN + body), privateKey).toString(
        'base64url',
      )
      const { token } = await claimBinding({ body, signature, publicKey: key }, now())

      return (await redeemDeviceJoinToken(token, { label: 'fixture', platform: 'linux' }))!
    },
  }
}

async function spare() {
  const machineId = await registerMachine(
    { provider: tag, providerRef: randomUUID(), region: STOCK_OFFER.region },
    now(),
  )

  machines.push(machineId)

  return install(machineId)
}

async function fixture() {
  const team = new ObjectId()
  const teamId = team.toHexString()
  const source = join(scratch, 'source')
  const destination = join(scratch, 'destination')

  teams.push(team)
  await db()
    .collection('teams')
    .insertOne({
      _id: team,
      members: [{ userId: actorId, role: 'ADMINISTRATOR' }],
    })
  const first = await spare()
  const reserved = await reserveMachine({ teamId, userId, attemptKey: 'fixture', quote }, now())
  const order = await linkPaidOrder(
    reserved._id,
    async () => ({
      quote,
      paid: true,
      granted: true,
      periodStart: now(),
      periodEnd: new Date(clock + 60_000),
    }),
    now(),
  )
  const joined = await first.join()
  const { ports: localPorts } = await simulation(join(scratch, 'storage'))
  const ports = { ...localPorts, ...recoveryState('copy-fixture') }

  ports.keys = {
    recipient: ports.keys.recipient.bind(null, 'team-a'),
    identity: ports.keys.identity.bind(null, 'team-a'),
  }
  ports.currentBinding = currentBinding
  ports.workspaceOf = async (team) => (team === teamId ? source : null)
  ports.mayRecover = async (user, team) => user === userId && team === teamId
  await mkdir(source)
  await writeFile(join(source, 'work.txt'), 'saved work')
  const copy = () =>
    backupTeam(
      { teamId, source: first.install, root: source, imageVersion: 'fixture-1' },
      ports,
      now(),
    )
  const { artifactId } = await copy()
  const bind = (target: typeof first.install) => {
    const recovery: Parameters<typeof restoreStockTeam>[3] = {
      ...ports,
      ...recoveryState('restore-fixture'),
      now,
      destinationMounted: async (team, install, folder) =>
        team === teamId &&
        install.machineId === target.machineId &&
        install.generation === target.generation &&
        folder === destination,
      verifyIsolation: async ({ source: old, evidence }) =>
        old.machineId === first.install.machineId &&
        old.generation === first.install.generation &&
        evidence.reference === 'operator-fixture',
    }
    const input = { userId, teamId, artifactId, restoreId: 'fixture', target, destination }

    return {
      recovery,
      restore: (evidence?: Parameters<typeof restoreStockTeam>[2]) =>
        restoreStockTeam(input, operator, evidence, recovery),
    }
  }

  return { teamId, order, joined, first, destination, artifactId, bind, copy }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('stock restore using the relocation domain', () => {
  beforeAll(async () => connectDb())
  afterEach(async () => {
    const inserted = teams.splice(0)

    await Promise.all([
      db()
        .collection('teams')
        .deleteMany({ _id: { $in: inserted } }),
      db()
        .collection<{ _id: string }>(CLOUD_RECOVERY_STATE)
        .deleteMany({
          _id: { $in: inserted.map((id) => new RegExp(`^${id.toHexString()}/`)) },
        }),
      stockOrders().deleteMany({ userId }),
      agentDevices().deleteMany({ userId }),
      agentMachines().deleteMany({ _id: { $in: machines.splice(0) } }),
      stockMachines().deleteMany({ provider: tag }),
      gestaoAudit().deleteMany({ operatorId: operator.id }),
      rm(scratch, { recursive: true, force: true }),
    ])
  })
  afterAll(async () => closeDb())

  test('holds the destination without writing or activating, then completes and replays', async () => {
    scratch = await mkdtemp(join(tmpdir(), 'stock-restore-'))
    const { teamId, order, joined, destination, bind } = await fixture()
    const next = await spare()
    const { restore, recovery } = bind(next.install)

    await expect(restore()).rejects.toMatchObject({ code: 'old_generation_running' })
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await stockMachines().findOne({ _id: next.install.machineId })).toMatchObject({
      orderId: order._id,
      restoreId: 'fixture',
    })
    expect((await teamOrder(teamId))?.deviceId).toBe(joined.deviceId)
    await expect(next.join()).rejects.toMatchObject({ code: 'binding_unavailable' })

    const evidence = { method: 'powered_off' as const, reference: 'operator-fixture' }

    await expect(restore({ ...evidence, reference: 'not-verified' })).rejects.toMatchObject({
      code: 'isolation_unproven',
    })
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' })
    const save = recovery.journal.save

    recovery.journal = {
      ...recovery.journal,
      async save(record) {
        if (record.step === 'ready') throw new Error('lost completion receipt')
        await save(record)
      },
    }
    await expect(restore(evidence)).rejects.toThrow('lost completion receipt')
    expect(await readFile(join(destination, 'work.txt'), 'utf8')).toBe('saved work')
    const resumed = await next.join()
    const newDevice = (await getAgentDevice(userId, resumed.deviceId))!

    expect(resumed.deviceId).not.toBe(joined.deviceId)
    expect(newDevice.credentialHash).toBeDefined()
    expect(await stockDenial((await getAgentDevice(userId, joined.deviceId))!)).toBe('ended')
    await appendFile(join(destination, 'work.txt'), ' and new work')
    const replay = bind(next.install).restore

    expect((await replay(evidence)).step).toBe('ready')
    expect((await replay()).step).toBe('ready')
    expect((await getAgentDevice(userId, resumed.deviceId))?.credentialHash).toBe(
      newDevice.credentialHash!,
    )
    expect(await agentDevices().countDocuments({ userId, 'box.teamId': teamId })).toBe(2)
    expect(await readFile(join(destination, 'work.txt'), 'utf8')).toBe('saved work and new work')
  })

  test('retries a failed journal write after the files land, preserving the copy and receipt', async () => {
    scratch = await mkdtemp(join(tmpdir(), 'stock-restore-'))
    const { teamId, artifactId, order, destination, bind, copy } = await fixture()
    const next = await spare()
    const { restore, recovery } = bind(next.install)
    const evidence = { method: 'powered_off' as const, reference: 'operator-fixture' }
    const entry = await recovery.catalog.find(teamId, artifactId)
    const file = join(scratch, 'storage', 'teams', teamId, `${artifactId}.tar.gz.age`)
    const archive = await readFile(file)
    const save = recovery.journal.save
    const recoveryStorage = recovery.storage

    recovery.storage = {
      ...recoveryStorage,
      async get(name) {
        await expect(copy()).rejects.toMatchObject({ code: 'recovery_busy' })

        return recoveryStorage.get(name)
      },
    }
    recovery.journal = {
      ...recovery.journal,
      async save(record) {
        if (record.step === 'restored') throw new Error('journal unavailable after write')
        await save(record)
      },
    }
    await expect(restore(evidence)).rejects.toThrow('journal unavailable after write')
    expect((await teamOrder(teamId))?.deviceId).toBe(order.deviceId)
    expect(await readFile(join(destination, 'work.txt'), 'utf8')).toBe('saved work')
    const nextProcess = bind(next.install)

    expect((await nextProcess.recovery.journal.get(teamId, 'fixture'))?.step).toBe('fenced')
    expect((await nextProcess.restore()).step).toBe('ready')
    expect(await nextProcess.recovery.catalog.find(teamId, artifactId)).toEqual(entry!)
    expect(await readFile(file)).toEqual(archive)
    expect((await teamOrder(teamId))?.previous?.isolated).toMatchObject(evidence)
  })

  test('requires a clean reinstall in place and preserves suspension', async () => {
    scratch = await mkdtemp(join(tmpdir(), 'stock-restore-'))
    const { teamId, order, joined, first, destination, bind } = await fixture()
    const suspendedAt = now()

    await stockOrders().updateOne(
      { _id: order._id },
      { $set: { access: { revision: 1, suspendedAt } } },
    )
    await expect(bind(first.install).restore()).rejects.toMatchObject({ code: 'stale_generation' })
    const next = await install(first.install.machineId)
    const { restore } = bind(next.install)
    const evidence = { method: 'powered_off' as const, reference: 'operator-fixture' }

    await expect(restore(evidence)).rejects.toMatchObject({ code: 'isolation_unproven' })
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await restore({ ...evidence, method: 'wiped' })).step).toBe('ready')
    const moved = (await teamOrder(teamId))!

    expect(moved.access).toEqual({ revision: 1, suspendedAt })
    expect(moved.deviceId).not.toBe(joined.deviceId)
    expect(await stockDenial((await getAgentDevice(userId, moved.deviceId!))!)).toBe('suspended')
    await expect(next.join()).rejects.toMatchObject({ code: 'binding_unavailable' })
  })

  test('a generation change mid-restore keeps the destination held and blocks promotion', async () => {
    scratch = await mkdtemp(join(tmpdir(), 'stock-restore-'))
    const { teamId, order, joined, first, bind } = await fixture()
    const next = await spare()
    const { restore, recovery } = bind(next.install)
    const { machineId, generation } = next.install
    const get = recovery.storage.get

    recovery.storage.get = async (name) => {
      expect(await renewGeneration(machineId, generation, now())).toBe(generation + 1)

      return get(name)
    }
    await expect(
      restore({ method: 'powered_off', reference: 'operator-fixture' }),
    ).rejects.toMatchObject({ code: 'machine_unavailable' })
    expect(await currentBinding(teamId)).toEqual(first.install)
    expect((await teamOrder(teamId))?.deviceId).toBe(joined.deviceId)
    expect(await stockMachines().findOne({ _id: machineId })).toMatchObject({
      generation: generation + 1,
      orderId: order._id,
      restoreId: 'fixture',
    })
    expect(await agentDevices().countDocuments({ userId, 'box.teamId': teamId })).toBe(1)
  })
})
