// One process of the crash test: runs a stage of a simulated sale and can kill itself right
// after its nth saved change, the way a server loses power.
import { ClientSession, Collection, ObjectId } from 'mongodb'
import { Hono } from 'hono'

import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession } from '@/lib/identity/sessions'
import { users } from '@/lib/identity/shared'
import { requireAuth, requireTeamMember, requireTeamRole } from '@/middleware/auth/core'

import { issueEnrollment, redeemEnrollment } from '@/mexerica/cloud-agent/enrollment'
import {
  cloudCheckouts,
  cloudOperatorNotices,
  ensureCheckoutIndexes,
} from '@/mexerica/cloud-checkout/store'
import { advancePendingCheckouts } from '@/mexerica/cloud-checkout/worker'
import { receiveSignal, registerMachine } from '@/mexerica/cloud-stock/machines'
import { reclaimStockMachine } from '@/mexerica/cloud-stock/reclaim'
import { ensureStockIndexes, stockMachines, stockOrders } from '@/mexerica/cloud-stock/store'
import { createCloudCustomerRoutes } from '@/mexerica/cloud-customer/routes'

import { createSimulatorActions } from '@/mexerica/cloud-sale-simulator/actions'
import { createCloudSaleSimulatorRoutes } from '@/mexerica/cloud-sale-simulator/routes'
import {
  SIMULATOR_REMIND_BEFORE_MS,
  TEST_SIMULATOR_OFFER,
  simulatorOfferFor,
} from '@/mexerica/cloud-sale-simulator/offer'
import { createCloudSaleSimulator } from '@/mexerica/cloud-sale-simulator/ports'

import type { SessionDeps } from '@/mexerica/cloud-binding/sessions'
import type { SimulatedAction } from '@/mexerica/cloud-sale-simulator/types'
import type { CustomerReadSettings } from '@/mexerica/cloud-customer/read'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const [stage, offset = '0', killAfter = '0'] = process.argv.slice(2)
const START = new Date('2099-03-20T12:00:00Z').getTime()
const TEAM = '64b000000000000000000001'
const USER = '64b000000000000000000002'
const MARKET = { billingCountry: 'BR', lockedCurrency: null }
const SIZE = { vcpus: 4, memoryGb: 8, diskGb: 80 }
const OPERATOR = { id: 'op-crash-test', role: 'owner' as const }
let at = new Date(START + Number(offset))
/** The offer changes soon after the first period, before an ended purchase is resumed. */
const OFFER_CHANGES = START + (31 * 24 * 60 + 2.5) * 60_000
const currentOffer = (selection?: { audience: 'personal' | 'business'; people: number }) => {
  const offer = selection
    ? simulatorOfferFor(selection.audience, selection.people)
    : TEST_SIMULATOR_OFFER

  return START + Number(offset) < OFFER_CHANGES ? offer : { ...offer, version: offer.version + 1 }
}
const sessions: SessionDeps = {
  bus: { publish: async () => undefined } as never,
  presence: { get: async () => false } as never,
}
const settings = {
  offerContext: async (
    _teamId: string,
    selection?: { audience: 'personal' | 'business'; people: number },
  ) => ({
    market: MARKET,
    offer: currentOffer(selection),
    enabledRegion: true,
    compatibleAI: true,
  }),
  graceMs: 60_000,
  keepMs: 300_000,
  remindBeforeMs: [...SIMULATOR_REMIND_BEFORE_MS],
  sessionTtlMs: 900_000,
  now: () => at,
  sessions,
}
const simulator = createCloudSaleSimulator(settings)
const customerSettings: CustomerReadSettings = {
  salesEnabled: () => true,
  offerContext: async (_teamId, selection) => ({
    market: MARKET,
    enabledRegion: true,
    compatibleAI: true,
    verifiedOffer: currentOffer(selection),
  }),
  salePorts: simulator.ports,
  graceMs: settings.graceMs,
  now: () => at,
}
const app = new Hono<{ Variables: TeamAuthVariables }>()
  .onError(errorHandler)
  .route('/cloud-sale-simulator', createCloudSaleSimulatorRoutes(simulator))
  .route(
    `/teams/:teamId/mexerica-cloud`,
    createCloudCustomerRoutes(customerSettings, {
      requireAuth,
      requireTeamMember: requireTeamMember(),
      requireAdministrator: requireTeamRole('ADMINISTRATOR'),
    }),
  )

/** Counts what stays after a crash: each write outside a transaction and each commit. */
function dieAfterSaved(limit: number) {
  let saved = 0
  const count = (target: object, name: string) => {
    const methods = target as Record<string, (...args: unknown[]) => Promise<unknown>>
    const original = methods[name]!

    methods[name] = async function (this: unknown, ...args: unknown[]) {
      const result = await original.apply(this, args)
      const open = args.some((arg) => arg && typeof arg === 'object' && 'session' in arg)

      const reservationCommitted =
        limit < 0 &&
        name === 'commitTransaction' &&
        (await cloudCheckouts().findOne({ teamId: TEAM, phase: 'pending' })) !== null
      const numberedWrite = limit > 0 && !open && ++saved === limit

      if (reservationCommitted || numberedWrite) process.kill(process.pid, 'SIGKILL')

      return result
    }
  }

  for (const name of ['insertOne', 'updateOne', 'updateMany', 'deleteOne', 'findOneAndUpdate'])
    count(Collection.prototype, name)
  count(ClientSession.prototype, 'commitTransaction')
}

const machineId = async () => (await stockMachines().findOne({}))!._id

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
  await users().insertOne({
    _id: new ObjectId(USER),
    email: 'crash-fixture@example.test',
    name: 'Crash fixture',
    username: USER,
    avatarURL: '',
    language: 'en-US',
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
}

async function reserveHttp() {
  const token = await createUserSession(USER)
  const auth = { Authorization: `Bearer ${token}` }
  const path = `/teams/${TEAM}/mexerica-cloud`
  const reviewed = await app.request(`${path}?audience=personal&people=1`, { headers: auth })
  const { offer } = (await reviewed.json()) as {
    offer: { revision: string; currency: string; amountMinor: number; units: number }
  }
  const response = await app.request(`${path}/reserve`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audience: 'personal',
      people: 1,
      interval: 'month',
      attemptKey: 'crash',
      returnTo: 'web',
      revision: offer.revision,
      currency: offer.currency,
      amountMinor: offer.amountMinor,
      units: offer.units,
    }),
  })

  if (reviewed.status !== 200 || response.status !== 201)
    throw new Error(`HTTP reserve failed: ${String(reviewed.status)} / ${String(response.status)}`)
}

async function resumeHttp() {
  const token = await createUserSession(USER)
  const auth = { Authorization: `Bearer ${token}` }
  const path = `/teams/${TEAM}/mexerica-cloud`
  const reviewed = await app.request(path, { headers: auth })
  const { resumeOffer } = (await reviewed.json()) as {
    resumeOffer: { revision: string; currency: string; amountMinor: number; units: number }
  }
  const response = await app.request(`${path}/resume`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      attemptKey: 'crash-resume',
      returnTo: 'web',
      revision: resumeOffer.revision,
      currency: resumeOffer.currency,
      amountMinor: resumeOffer.amountMinor,
      units: resumeOffer.units,
    }),
  })

  if (response.status !== 200) throw new Error(`HTTP resume failed: ${await response.text()}`)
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
  const [sale, order, machine, checkouts, orders, notices] = await Promise.all([
    cloudCheckouts().findOne({}),
    stockOrders().findOne({}),
    stockMachines().findOne({}),
    cloudCheckouts().countDocuments(),
    stockOrders().countDocuments(),
    cloudOperatorNotices().countDocuments(),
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
    notices,
    resume: sale?.resumeAttempt?.status ?? null,
    versions: [sale?.quote, order?.quote, sale?.renewal?.allocation.quote].map(
      (quote) => quote?.version ?? null,
    ),
  }
}

await connectDb()
await Promise.all([ensureStockIndexes(), ensureCheckoutIndexes()])
if (Number(killAfter) !== 0) dieAfterSaved(Number(killAfter))
if (stage === 'setup') await setup()
else if (stage === 'reserve' || stage === 'reserve-crash') await reserveHttp()
else if (stage === 'resume') await resumeHttp()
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
