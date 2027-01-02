import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { requireDeviceAccess } from '@/lib/agent/devices/box-access'
import { deleteBox } from '@/lib/agent/devices/box-delete'
import { pauseBox, resumeBox } from '@/lib/agent/devices/box-instabox'
import { boxState } from '@/lib/agent/devices/box-instabox-state'
import { agentDevices, listTeamBoxes } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'

import { gestaoAudit } from '../gestao/audit'
import { killDepartedBox } from '../team-data/origin/box-departures'

import { eligibleMachines, offerAvailable, receiveSignal, renewGeneration } from './machines'
import { addStockMachine, listStock, setStockMachine } from './operator'
import { linkPaidOrder, reserveMachine, teamOrder } from './orders'
import { stockMachines, stockOrders } from './store'

import type { CommercialReading, ReadCommerce, StockQuote } from './commerce'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const NOW = new Date('2099-03-20T12:00:00Z')
const after = (seconds: number) => new Date(NOW.getTime() + seconds * 1000)
const owner = { id: new ObjectId().toHexString(), role: 'owner' as const }
const viewer = { id: new ObjectId().toHexString(), role: 'viewer' as const }
const teams: ObjectId[] = []

/** Synthetic values only. */
const QUOTE: StockQuote = {
  offerId: 'box-4x8-v1',
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 1,
  interval: 'month',
  planId: 'plan-test',
  priceId: 'price-test',
}

/** A synthetic event of payment and plan, covering the reserved quote for thirty days. */
const reading = (change: Partial<CommercialReading> = {}): CommercialReading => ({
  paid: true,
  granted: true,
  quote: QUOTE,
  periodStart: NOW,
  periodEnd: after(30 * 86_400),
  ...change,
})

const yes: ReadCommerce = async () => reading()

async function fictitiousTeam(role = 'ADMINISTRATOR') {
  const _id = new ObjectId()
  const userId = new ObjectId()

  teams.push(_id)
  await db()
    .collection('teams')
    .insertOne({
      _id,
      name: 'Fictitious',
      ownerID: userId,
      members: [{ userId, role, joinedAt: NOW }],
      createdAt: NOW,
      updatedAt: NOW,
    })

  return { teamId: _id.toHexString(), userId: userId.toHexString() }
}

const order = (team: { teamId: string; userId: string }, attemptKey = 'attempt-1', now = NOW) =>
  reserveMachine({ ...team, attemptKey, quote: QUOTE }, now)

/** The simulated agent: one healthy report of a machine large enough for the offer. */
const report = (machineId: string, now = NOW, healthy = true, generation = 1) =>
  receiveSignal(
    { machineId, generation, healthy, size: { vcpus: 4, memoryGb: 8, diskGb: 80 } },
    now,
  )

async function readyMachine(provider = 'provider-a', providerRef: string = crypto.randomUUID()) {
  const id = await addStockMachine(owner, { provider, providerRef, region: 'eu' }, NOW)

  await setStockMachine(owner, id, { verified: true }, NOW)
  await report(id)

  return id
}

describe.skipIf(!mongoEnabled)('cloud machine stock', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    await Promise.all([
      stockMachines().deleteMany({}),
      stockOrders().deleteMany({}),
      agentDevices().deleteMany({ 'box.provider': 'stock' }),
    ])
  })

  afterAll(async () => {
    await Promise.all([
      stockMachines().deleteMany({}),
      stockOrders().deleteMany({}),
      agentDevices().deleteMany({ 'box.provider': 'stock' }),
      db()
        .collection('teams')
        .deleteMany({ _id: { $in: teams } }),
      gestaoAudit().deleteMany({ operatorId: { $in: [owner.id, viewer.id] } }),
    ])
    await closeDb()
  })

  test('only a verified, healthy, recently seen machine of the offer is on sale', async () => {
    const id = await addStockMachine(
      owner,
      { provider: 'provider-a', providerRef: 'contract-1', region: 'eu' },
      NOW,
    )
    const team = await fictitiousTeam()
    const refused = async (now = NOW) => {
      expect(await offerAvailable(now)).toBe(false)
      await expect(order(team, 'attempt-1', now)).rejects.toMatchObject({ code: 'out_of_stock' })
    }

    await refused()
    await report(id)
    await refused()
    await setStockMachine(owner, id, { verified: true }, NOW)
    expect(await offerAvailable(NOW)).toBe(true)
    await refused(after(91))
    await report(id, after(1), false)
    await refused(after(1))
    expect(await report(id, after(2), true, 2)).toBe(false)
    expect(await report(id, NOW)).toBe(false)
    await refused(after(2))
    await report(id, after(3))
    await setStockMachine(owner, id, { blocked: true }, NOW)
    await refused(after(3))
    await setStockMachine(owner, id, { blocked: false }, NOW)
    await receiveSignal(
      { machineId: id, generation: 1, healthy: true, size: { vcpus: 2, memoryGb: 8, diskGb: 80 } },
      after(4),
    )
    await refused(after(4))
    expect(await stockOrders().countDocuments()).toBe(0)
  })

  test('a machine six days from its paid-through date is withheld; one eight days away is eligible', async () => {
    const expiring = await readyMachine('provider-a', 'contract-six-days')
    const safe = await readyMachine('provider-a', 'contract-eight-days')

    await stockMachines().updateOne(
      { _id: expiring },
      {
        $set: {
          terms: {
            costMinor: 5,
            currency: 'brl',
            paidUntil: new Date('2099-03-26T00:00:00.000Z'),
          },
        },
      },
    )
    await stockMachines().updateOne(
      { _id: safe },
      {
        $set: {
          terms: {
            costMinor: 5,
            currency: 'eur',
            paidUntil: new Date('2099-03-28T00:00:00.000Z'),
          },
        },
      },
    )

    expect(await stockMachines().countDocuments(eligibleMachines(NOW))).toBe(1)
    expect(await offerAvailable(NOW)).toBe(true)
    const team = await fictitiousTeam()
    const reserved = await order(team)

    expect(reserved.machineId).toBe(safe)
  })

  test('the same contract registered again is the same machine', async () => {
    const first = await readyMachine('provider-a', 'contract-1')

    expect(await readyMachine('provider-a', 'contract-1')).toBe(first)
    expect(await readyMachine('provider-b', 'contract-1')).not.toBe(first)
    expect(await stockMachines().countDocuments()).toBe(2)
  })

  test('many teams after the last machine: one order wins', async () => {
    const machineId = await readyMachine()
    const buyers = await Promise.all(Array.from({ length: 100 }, () => fictitiousTeam()))
    const results = await Promise.allSettled(buyers.map((team) => order(team)))
    const won = results.filter((result) => result.status === 'fulfilled')

    expect(won).toHaveLength(1)
    for (const result of results)
      if (result.status === 'rejected')
        expect(result.reason).toMatchObject({ code: 'out_of_stock' })
    expect(await stockOrders().countDocuments()).toBe(1)
    expect((await stockMachines().findOne({ _id: machineId }))?.orderId).toBe(won[0]!.value._id)
  }, 60_000)

  test('a repeated attempt is the same order and holds one machine', async () => {
    await readyMachine()
    await readyMachine()
    const team = await fictitiousTeam()
    const same = await Promise.all(Array.from({ length: 8 }, () => order(team)))

    expect(new Set(same.map((made) => made._id)).size).toBe(1)
    expect(await stockMachines().countDocuments({ orderId: { $exists: true } })).toBe(1)
    await expect(order(team, 'attempt-2')).rejects.toMatchObject({ code: 'order_exists' })
  })

  test('two different attempts of one team at once make one order', async () => {
    await readyMachine()
    await readyMachine()
    const team = await fictitiousTeam()
    const results = await Promise.allSettled([order(team, 'a'), order(team, 'b')])

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(await stockMachines().countDocuments({ orderId: { $exists: true } })).toBe(1)
  })

  test('only a team administrator orders', async () => {
    await readyMachine()
    const viewerTeam = await fictitiousTeam('VIEWER')
    const stranger = await fictitiousTeam()

    await expect(order(viewerTeam)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(
      order({ teamId: viewerTeam.teamId, userId: stranger.userId }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })

  test('linking happens once, however often it is asked', async () => {
    await readyMachine()
    const team = await fictitiousTeam()
    const made = await order(team)

    const linked = await Promise.all(
      Array.from({ length: 8 }, () => linkPaidOrder(made._id, yes, NOW)),
    )

    expect(new Set(linked.map((each) => each.deviceId)).size).toBe(1)
    expect((await linkPaidOrder(made._id, yes, after(600))).deviceId).toBe(linked[0]!.deviceId!)
    expect((await listTeamBoxes(team.teamId)).map(({ box }) => box?.agentOnly)).toEqual([true])
    expect((await listTeamBoxes(team.teamId)).map((box) => box.deviceId)).toEqual([
      linked[0]!.deviceId!,
    ])
  })

  test('a held reservation links after its contract enters the final seven days', async () => {
    const machineId = await readyMachine()
    const paidUntil = new Date(NOW.getTime() + 7 * 86_400_000)

    await stockMachines().updateOne(
      { _id: machineId },
      { $set: { terms: { costMinor: 1, currency: 'usd', paidUntil } } },
    )
    const team = await fictitiousTeam()
    const made = await order(team)
    const paidAt = after(86_400)

    await report(machineId, paidAt)
    expect(
      await stockMachines().findOne({ ...eligibleMachines(paidAt), _id: machineId }),
    ).toBeNull()
    const linked = await linkPaidOrder(made._id, yes, paidAt)

    expect(linked).toMatchObject({ status: 'linked', machineId, generation: 1 })
    expect(await listTeamBoxes(team.teamId)).toHaveLength(1)
  })

  test('a reading that does not cover the frozen quote keeps the machine held', async () => {
    const machineId = await readyMachine()
    const team = await fictitiousTeam()
    const made = await order(team)
    const readings: (CommercialReading | null)[] = [
      null,
      reading({ paid: false }),
      reading({ granted: false }),
      reading({ periodStart: after(1) }),
      reading({ periodEnd: NOW }),
      ...Object.keys(QUOTE).map((field) => reading({ quote: { ...QUOTE, [field]: 'other' } })),
    ]

    for (const answer of readings)
      expect((await linkPaidOrder(made._id, async () => answer, NOW)).status).toBe('reserved')
    expect((await teamOrder(team.teamId))?.quote).toEqual(QUOTE)
    expect(await listTeamBoxes(team.teamId)).toEqual([])
    expect((await stockMachines().findOne({ _id: machineId }))?.orderId).toBe(made._id)
    expect(await offerAvailable(after(365 * 86_400))).toBe(false)
  })

  test('a reinstalled machine is not handed over to the earlier reservation', async () => {
    const machineId = await readyMachine()
    const team = await fictitiousTeam()
    const made = await order(team)

    await renewGeneration(machineId, 1, NOW)
    await setStockMachine(owner, machineId, { verified: true }, NOW)
    expect(await report(machineId, after(1), true, 2)).toBe(true)
    await expect(linkPaidOrder(made._id, yes, NOW)).rejects.toMatchObject({
      code: 'machine_unavailable',
    })
    expect(await listTeamBoxes(team.teamId)).toEqual([])
  })

  test('a renewal happens once and never returns a held machine to the stock', async () => {
    const machineId = await readyMachine()
    const team = await fictitiousTeam()
    const expiresAt = after(1800)
    const made = await reserveMachine(
      { ...team, attemptKey: 'attempt-1', quote: QUOTE, expiresAt },
      NOW,
    )

    expect((await teamOrder(team.teamId))?.expiresAt).toEqual(expiresAt)
    await setStockMachine(owner, machineId, { blocked: true }, NOW)
    const renewals = await Promise.all([
      renewGeneration(machineId, 1, after(1)),
      renewGeneration(machineId, 1, after(1)),
    ])

    expect(renewals.filter((generation) => generation === 2)).toHaveLength(1)
    expect(renewals.filter((generation) => generation === null)).toHaveLength(1)
    const machine = await stockMachines().findOne({ _id: machineId })

    expect(machine).toMatchObject({ verified: false, healthy: false, blocked: true })
    expect(machine?.orderId).toBe(made._id)
    expect(machine?.size).toBeUndefined()
    expect(machine?.lastSignalAt).toBeUndefined()
    expect(await report(machineId, after(2))).toBe(false)
    await setStockMachine(owner, machineId, { blocked: false, verified: true }, NOW)
    expect(await report(machineId, after(2), true, 2)).toBe(true)
    expect(await offerAvailable(after(2))).toBe(false)
  })

  test('a machine that stopped reporting is not handed over', async () => {
    await readyMachine()
    const team = await fictitiousTeam()
    const made = await order(team)

    await expect(linkPaidOrder(made._id, yes, after(91))).rejects.toMatchObject({
      code: 'machine_unavailable',
    })
    expect((await teamOrder(team.teamId))?.status).toBe('reserved')
    expect(await listTeamBoxes(team.teamId)).toEqual([])
  })

  test('another team sees neither the order nor the computer', async () => {
    await readyMachine()
    const [mine, other] = [await fictitiousTeam(), await fictitiousTeam()]
    const made = await linkPaidOrder((await order(mine))._id, yes, NOW)

    expect(await teamOrder(other.teamId)).toBeNull()
    expect(await listTeamBoxes(other.teamId)).toEqual([])
    await expect(
      requireDeviceAccess(other.userId, other.teamId, made.deviceId!, 'use'),
    ).rejects.toMatchObject({ code: 'device_not_found' })
    await expect(
      requireDeviceAccess(mine.userId, mine.teamId, made.deviceId!, 'use'),
    ).resolves.toMatchObject({ deviceId: made.deviceId })
  })

  test('the computer never reaches the provider of other cloud computers', async () => {
    await readyMachine()
    const team = await fictitiousTeam()
    const { deviceId } = await linkPaidOrder((await order(team))._id, yes, NOW)
    const [device] = await listTeamBoxes(team.teamId)
    const refused = { message: 'This computer is not managed here' }

    expect(await boxState(device!, false)).toBe('connecting')
    await expect(pauseBox(team.userId, deviceId!)).rejects.toMatchObject(refused)
    await expect(resumeBox(team.userId, deviceId!)).rejects.toBeDefined()
    await expect(deleteBox(team.userId, deviceId!)).rejects.toMatchObject(refused)
    expect(await listTeamBoxes(team.teamId)).toHaveLength(1)
    expect(
      await killDepartedBox({
        _id: `${team.userId}:${deviceId}`,
        userId: team.userId,
        deviceId: deviceId!,
        teamId: team.teamId,
        box: device!.box!,
        recordedAt: NOW,
      }),
    ).toBe(true)
  })

  test('only an owner of the management area uses the stock, and it is recorded', async () => {
    const input = { provider: 'provider-a', providerRef: 'contract-9', region: 'eu' }
    const forbidden = { code: 'forbidden' }

    await expect(addStockMachine(viewer, input, NOW)).rejects.toMatchObject(forbidden)
    await expect(listStock(viewer, NOW)).rejects.toMatchObject(forbidden)
    await expect(setStockMachine(viewer, 'any', { verified: true }, NOW)).rejects.toMatchObject(
      forbidden,
    )
    expect(await stockMachines().countDocuments()).toBe(0)
    expect(
      await gestaoAudit().countDocuments({ operatorId: viewer.id, outcome: 'refused' }),
    ).toBeGreaterThanOrEqual(3)
    await addStockMachine(owner, input, NOW)
    expect((await listStock(owner, NOW)).machines).toHaveLength(1)
  })
})
