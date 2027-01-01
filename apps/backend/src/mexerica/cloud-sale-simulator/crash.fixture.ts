// One process of the crash test: runs a stage of a simulated sale and can kill itself right
// after its nth saved change, the way a server loses power.
import { ClientSession, Collection, ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { issueEnrollment, redeemEnrollment } from '../cloud-agent/enrollment'
import { reserveForCheckout } from '../cloud-checkout/reserve'
import { cloudCheckouts, ensureCheckoutIndexes } from '../cloud-checkout/store'
import { advancePendingCheckouts } from '../cloud-checkout/worker'
import { resolveCloudOffer } from '../cloud-commerce/offer'
import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { reclaimStockMachine } from '../cloud-stock/reclaim'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'

import { createSimulatorActions } from './actions'
import { TEST_SIMULATOR_OFFER } from './offer'
import { createCloudSaleSimulator } from './ports'

import type { SessionDeps } from '../cloud-binding/sessions'
import type { SimulatedAction } from './types'

const [stage, offset = '0', killAfter = '0'] = process.argv.slice(2)
const START = new Date('2099-03-20T12:00:00Z').getTime()
const TEAM = '64b000000000000000000001'
const USER = '64b000000000000000000002'
const MARKET = { billingCountry: 'BR', lockedCurrency: null }
const SIZE = { vcpus: 4, memoryGb: 8, diskGb: 80 }
const OPERATOR = { id: 'op-crash-test', role: 'owner' as const }
let at = new Date(START + Number(offset))
const sessions: SessionDeps = {
  bus: { publish: async () => undefined } as never,
  presence: { get: async () => false } as never,
}
const settings = {
  offerContext: async () => ({
    market: MARKET,
    offer: TEST_SIMULATOR_OFFER,
    enabledRegion: true,
    compatibleAI: true,
  }),
  graceMs: 60_000,
  keepMs: 300_000,
  sessionTtlMs: 900_000,
  now: () => at,
  sessions,
}
const simulator = createCloudSaleSimulator(settings)

/** Counts what stays after a crash: each write outside a transaction and each commit. */
function dieAfterSaved(limit: number) {
  let saved = 0
  const count = (target: object, name: string) => {
    const methods = target as Record<string, (...args: unknown[]) => Promise<unknown>>
    const original = methods[name]!

    methods[name] = async function (this: unknown, ...args: unknown[]) {
      const result = await original.apply(this, args)
      const open = args.some((arg) => arg && typeof arg === 'object' && 'session' in arg)

      if (!open && ++saved === limit) process.kill(process.pid, 'SIGKILL')

      return result
    }
  }

  for (const name of ['insertOne', 'updateOne', 'updateMany', 'deleteOne', 'findOneAndUpdate'])
    count(Collection.prototype, name)
  count(ClientSession.prototype, 'commitTransaction')
}

async function machineId() {
  return (await stockMachines().findOne({}))!._id
}

async function signal() {
  const { _id, generation } = (await stockMachines().findOne({}))!

  await receiveSignal({ machineId: _id, generation, healthy: true, size: SIZE }, at)
}

async function setup() {
  await db().dropDatabase()
  await Promise.all([ensureStockIndexes(), ensureCheckoutIndexes(), simulator.ensureIndexes()])
  await db()
    .collection('teams')
    .insertOne({
      _id: new ObjectId(TEAM),
      name: 'Fictitious team',
      ownerID: new ObjectId(USER),
      members: [{ userId: new ObjectId(USER), role: 'ADMINISTRATOR', joinedAt: at }],
      createdAt: at,
      updatedAt: at,
    })
  const id = await registerMachine(
    { provider: 'provider-a', providerRef: 'crash-test', region: 'eu' },
    at,
  )
  const { code } = await issueEnrollment(id, at)

  await redeemEnrollment({ code, publicKey: 'A'.repeat(43) }, at)
  await signal()
  await stockMachines().updateOne({ _id: id }, { $set: { verified: true } })
  const offer = resolveCloudOffer(TEST_SIMULATOR_OFFER, MARKET, true, 'month')

  if (!('quote' in offer)) throw new Error('Expected the test offer')
  await reserveForCheckout(
    {
      teamId: TEAM,
      userId: USER,
      attemptKey: 'crash',
      quote: offer.quote,
      expiresAt: new Date(START + 30 * 60_000),
    },
    at,
  )
}

/** The provider changes on its own; no event reaches the server, so only the passes can see it. */
async function provider(action: SimulatedAction) {
  const sale = (await cloudCheckouts().findOne({}))!
  const quiet = createSimulatorActions(
    simulator.ports,
    async () => {},
    () => at,
    settings,
  )

  await quiet.act(sale.simulated!.session.checkoutId, action)
}

async function passes(rounds = 1) {
  for (let round = 0; round < rounds; round += 1) {
    await advancePendingCheckouts(simulator.ports, at)
    await simulator.renewalPass(at)
    await simulator.deliveryPass(at)
    at = new Date(at.getTime() + 61_000)
  }
}

async function state() {
  const [sale, order, machine, checkouts, orders] = await Promise.all([
    cloudCheckouts().findOne({}),
    stockOrders().findOne({}),
    stockMachines().findOne({}),
    cloudCheckouts().countDocuments(),
    stockOrders().countDocuments(),
  ])

  return {
    phase: sale?.phase,
    attached: sale?.simulated?.attachKeys.length,
    invoices: sale?.simulated?.invoices.length,
    refunded: sale?.simulated?.refundKeys.length,
    review: sale?.review ?? sale?.manualReview ?? sale?.paymentReview ?? null,
    renewal: sale?.renewal?.status ?? null,
    pending: sale?.renewal?.pending.length ?? null,
    order: order?.status,
    suspended: Boolean(order?.access?.suspendedAt),
    held: Boolean(machine?.orderId),
    reentry: machine?.reentryRequired ?? false,
    checkouts,
    orders,
  }
}

await connectDb()
await Promise.all([ensureStockIndexes(), ensureCheckoutIndexes()])
if (Number(killAfter) > 0) dieAfterSaved(Number(killAfter))
if (stage === 'setup') await setup()
else if (stage === 'signal') await signal()
else if (stage === 'passes') await passes()
else if (stage === 'recover') await passes(6)
else if (stage === 'reclaim')
  await reclaimStockMachine(
    OPERATOR,
    await machineId(),
    'crash-test',
    at,
    sessions,
    simulator.ports,
  )
else if (stage === 'drop') await db().dropDatabase()
else if (stage !== 'state') await provider(stage as SimulatedAction)
if (stage === 'state') console.log(`STATE ${JSON.stringify(await state())}`)
await closeDb()
process.exit(0)
