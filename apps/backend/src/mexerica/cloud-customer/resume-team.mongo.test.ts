// Bringing an ended purchase back when the team or the offer changed since it was bought.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { transferTeamComputers } from '@/lib/agent/devices/device-grants'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { deleteTeam } from '@/lib/identity/team-removal'
import { teams, users } from '@/lib/identity/shared'

import { stockDenial } from '../cloud-binding/gate'
import { attachInTime } from '../cloud-checkout/attach'
import { cloudCheckouts, cloudSubscriptionEndings } from '../cloud-checkout/store'
import { bindingOf } from '../cloud-commerce/renewal-state'
import { cloudHistory } from '../cloud-history/store'
import { advancePendingCheckouts } from '../cloud-checkout/worker'
import { TEST_SIMULATOR_OFFER, simulatorOfferFor } from '../cloud-sale-simulator/offer'
import { createCloudSaleSimulator } from '../cloud-sale-simulator/ports'
import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'
import { MEXERICA_TEAM_DATA } from '../team-data/registry'

import { cloudNotifyMe, notifyAvailableCloudMachines, requestCloudNotifyMe } from './notify-me'
import { customerPurchaseView } from './purchase-read'
import { reserveCloudPurchase } from './reserve-purchase'
import { resumeCloudPurchase } from './resume-purchase'
import { readResumeOffer } from './resume-offer-read'
import { sendCloudRetentionEmails } from './retention-notices'

import type { SessionDeps } from '../cloud-binding/sessions'
import type { SalePorts } from '../cloud-checkout/ports'
import type { CustomerReadSettings } from './read'

const start = new Date('2099-05-01T12:00:00Z')
const MINUTE = 60_000
const graceMs = MINUTE
const keepMs = 60 * MINUTE
const size = {
  vcpus: STOCK_OFFER.vcpus,
  memoryGb: STOCK_OFFER.memoryGb,
  diskGb: STOCK_OFFER.diskGb,
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'resuming after the team or the offer changed',
  () => {
    const [owner, buyer, other, viewer] = [0, 1, 2, 3].map(() => new ObjectId()) as [
      ObjectId,
      ObjectId,
      ObjectId,
      ObjectId,
    ]
    const team = new ObjectId()
    const teamId = team.toHexString()
    const provider = `resume-team-${teamId}`
    const id = (who: ObjectId) => who.toHexString()
    const market = { billingCountry: 'BR', lockedCurrency: null }
    let clock = start
    let version = 1
    let units = 1
    let sold = true
    const sessions: SessionDeps = {
      bus: { publish: async () => undefined } as never,
      presence: { get: async () => null } as never,
    }
    const offerFor = (audience: 'personal' | 'business', people: number) => {
      const offer = simulatorOfferFor(audience, people)

      return version === 1
        ? { ...offer, units }
        : {
            ...offer,
            units,
            version,
            local: { ...offer.local, amountMinor: offer.local.amountMinor + 2 },
            international: {
              ...offer.international,
              amountMinor: offer.international.amountMinor + 2,
            },
          }
    }
    const simulator = createCloudSaleSimulator({
      offerContext: async (_id, selection) => ({
        market,
        offer: selection ? offerFor(selection.audience, selection.people) : TEST_SIMULATOR_OFFER,
        enabledRegion: true,
        compatibleAI: true,
      }),
      graceMs,
      keepMs,
      remindBeforeMs: [10 * MINUTE],
      sessionTtlMs: 15 * MINUTE,
      now: () => clock,
      sessions,
    })
    const settings: CustomerReadSettings = {
      salesEnabled: () => sold,
      offerContext: async (_id, selection) => ({
        market,
        enabledRegion: true,
        compatibleAI: true,
        verifiedOffer: selection ? offerFor(selection.audience, selection.people) : null,
      }),
      salePorts: simulator.ports,
      graceMs,
      connected: async () => true,
      now: () => clock,
    }
    const sale = async () => (await cloudCheckouts().findOne({ teamId }))!
    const order = async () => (await stockOrders().findOne({ teamId }))!
    const device = async () => (await agentDevices().findOne({ 'box.teamId': teamId }))!
    const member = (who: ObjectId, set: Record<string, unknown>) =>
      teams().updateOne(
        { _id: team, 'members.userId': who },
        {
          $set: Object.fromEntries(
            Object.entries(set).map(([key, value]) => [`members.$.${key}`, value]),
          ),
        },
      )

    async function healthy() {
      const machine = (await stockMachines().findOne({ provider }))!

      await receiveSignal(
        { machineId: machine._id, generation: machine.generation, healthy: true, size },
        clock,
      )
    }

    async function passes(at: Date) {
      clock = at
      await healthy()
      for (let round = 0; round < 3; round += 1) {
        await advancePendingCheckouts(simulator.ports, clock)
        await simulator.renewalPass(clock)
        await simulator.deliveryPass(clock)
        clock = new Date(clock.getTime() + 61_000)
      }
    }

    const act = async (action: Parameters<typeof simulator.act>[1]) =>
      simulator.act((await sale()).session!.checkoutId, action)

    const reviewed = async () => {
      const offer = (await readResumeOffer(teamId, settings, null))!

      return {
        revision: offer.revision,
        currency: offer.currency,
        amountMinor: offer.amountMinor,
        units: offer.units!,
      }
    }
    const resume = async (
      who: ObjectId,
      attemptKey: string,
      offer?: Awaited<ReturnType<typeof reviewed>>,
      using = settings,
    ) =>
      resumeCloudPurchase(
        {
          teamId,
          userId: id(who),
          request: { attemptKey, returnTo: 'web', ...(offer ?? (await reviewed())) },
        },
        using,
      )

    /** Bought by `buyer`, delivered, then ended without a renewal and kept. */
    async function retained() {
      await healthy()
      await reserveCloudPurchase(
        {
          teamId,
          userId: id(buyer),
          seatsUsed: 4,
          language: 'en',
          request: {
            audience: 'business',
            people: 4,
            interval: 'month',
            attemptKey: 'bought',
            returnTo: 'web',
            revision: '1',
            currency: 'BRL',
            amountMinor: 9,
            units: 1,
          },
        },
        settings,
      )
      await act('approve')
      await passes(clock)
      const end = (await sale()).renewal!.cycle.periodEnd

      clock = end
      await act('renew')
      await act('refuse')
      await act('cancel')
      await passes(new Date(end.getTime() + 2 * MINUTE))
      expect((await sale()).renewal?.status).toBe('retained')
    }

    async function paidAndBack() {
      await act('approve')
      await passes(clock)
      const [now, held, box] = [await sale(), await order(), await device()]

      expect(now.renewal?.status).toBe('active')
      expect(now.paymentReview).toBeUndefined()
      expect(held.access?.suspendedAt).toBeUndefined()
      expect(await stockDenial(box)).toBeNull()

      return { now, held }
    }

    beforeAll(async () => {
      await connectDb()
      await simulator.ensureIndexes()
    })

    beforeEach(async () => {
      clock = start
      version = 1
      units = 1
      sold = true
      await clean()
      await users().insertMany(
        [owner, buyer, other, viewer].map((_id, index) => ({
          _id,
          email: `person-${String(index)}@example.test`,
          name: 'Test account',
          username: id(_id),
          avatarURL: '',
          language: 'en-US',
          createdAt: start,
          updatedAt: start,
        })),
      )
      await teams().insertOne({
        _id: team,
        ownerID: owner,
        name: 'Fixture team',
        avatarUrl: '',
        contactEmails: [],
        members: [
          ...[owner, buyer, other].map((userId) => ({
            userId,
            role: 'ADMINISTRATOR' as const,
            joinedAt: start,
          })),
          { userId: viewer, role: 'VIEWER' as const, joinedAt: start },
        ],
        createdAt: start,
        updatedAt: start,
      })
      const machineId = await registerMachine({ provider, providerRef: 'one', region: 'eu' }, start)

      await stockMachines().updateOne({ _id: machineId }, { $set: { verified: true } })
    })

    async function clean() {
      const sales = await cloudCheckouts().distinct('_id', { teamId })

      await Promise.all([
        cloudSubscriptionEndings().deleteMany({ _id: { $in: sales } }),
        cloudCheckouts().deleteMany({ teamId }),
        stockOrders().deleteMany({ teamId }),
        stockMachines().deleteMany({ provider }),
        agentDevices().deleteMany({ 'box.teamId': teamId }),
        cloudNotifyMe().deleteMany({ teamId }),
        cloudHistory().deleteMany({ team: teamId }),
        teams().deleteOne({ _id: team }),
        users().deleteMany({ _id: { $in: [owner, buyer, other, viewer] } }),
      ])
    }

    afterAll(async () => {
      await clean()
      await closeDb()
    })

    test.each(['offer', 'attach'] as const)(
      'a resume at its %s step leaves nothing to pay once the team is deleted',
      async (step) => {
        await retained()
        clock = new Date(clock.getTime() + 20 * MINUTE)
        const offer = await reviewed()
        const { _id } = await sale()
        const reached = Promise.withResolvers<void>()
        const gate = Promise.withResolvers<void>()
        const held = async () => {
          reached.resolve()
          await gate.promise
        }
        const salePorts: SalePorts = {
          ...simulator.ports,
          ...(step === 'offer'
            ? { offer: (accepted) => held().then(() => simulator.ports.offer(accepted)) }
            : {
                attach: (intent, options) =>
                  held().then(() => simulator.ports.attach(intent, options)),
              }),
        }
        const opening = resume(owner, 'racing', offer, { ...settings, salePorts }).catch(
          (error: unknown) => error,
        )

        await reached.promise
        expect(await deleteTeam(teamId, id(owner))).toBe('deleted')
        await advancePendingCheckouts(simulator.ports, clock)
        gate.resolve()
        const opened = await opening

        if (step === 'offer') {
          expect(opened).toMatchObject({ code: 'not_found' })
          expect((await sale()).resumeAttempt).toBeUndefined()
        } else {
          expect((await sale()).session!.resumeKey).toBe('racing')
          await act('approve')
          expect(await simulator.ports.find(_id)).toMatchObject({
            stripe: { subscriptionActive: true },
          })
        }
        for (let pass = 0; pass < 12; pass += 1) {
          clock = new Date(clock.getTime() + 6 * MINUTE)
          await advancePendingCheckouts(simulator.ports, clock)
          await simulator.renewalPass(clock)
        }
        expect(await simulator.ports.find(_id)).toMatchObject({
          stripe: { subscriptionActive: false },
        })
        expect(await cloudSubscriptionEndings().findOne({ _id })).toBeNull()
      },
    )

    test('a purchase suspended by management opens no payment', async () => {
      await retained()
      await stockOrders().updateMany({ teamId }, { $set: { 'access.operatorSuspendedAt': clock } })
      await expect(resume(owner, 'while-suspended')).rejects.toMatchObject({
        code: 'needs_support',
      })
      expect((await sale()).resumeAttempt).toBeUndefined()
    })

    test('the buyer became a member: another administrator resumes the same computer', async () => {
      await retained()
      const before = await order()

      await member(buyer, { role: 'VIEWER' })
      const opened = await resume(other, 'by-other')

      expect(opened).toMatchObject({ step: 'waiting_payment', paymentUrl: expect.any(String) })
      for (const who of [owner, buyer])
        expect(
          await customerPurchaseView({
            teamId,
            userId: id(who),
            isAdministrator: true,
            now: clock,
          }),
        ).toEqual({ step: 'waiting_payment' })
      const { held } = await paidAndBack()

      expect(held).toMatchObject({ machineId: before.machineId, deviceId: before.deviceId! })
    })

    test('a subscription ended for good is a new one once the resume is paid', async () => {
      await retained()
      await cloudCheckouts().updateOne({ teamId }, { $set: { subscriptionEndedAt: clock } })
      await resume(owner, 'after-the-end')
      expect((await sale()).subscriptionEndedAt).toBeInstanceOf(Date)
      const { now } = await paidAndBack()

      expect(now.subscriptionEndedAt).toBeUndefined()
    })

    test('a purchase left with only its second computer resumes that one', async () => {
      await retained()
      const first = await order()
      const before = await sale()
      const kept = { ...first, _id: `${first._id}-2`, purchaseId: before._id, unit: 2 }
      const allocation = { ...before.renewal!.allocation, _id: kept._id }
      const binding = bindingOf({
        ...before.renewal!,
        allocation,
        allocations: [allocation],
        stripeCustomerId: before.session!.stripeCustomerId,
      })

      await stockOrders().deleteOne({ _id: first._id })
      await stockOrders().insertOne(kept)
      await stockMachines().updateOne({ _id: first.machineId }, { $set: { orderId: kept._id } })
      await cloudCheckouts().updateOne(
        { _id: before._id },
        {
          $set: {
            'renewal.allocation': allocation,
            'renewal.allocations': [allocation],
            'renewal.binding': binding,
            'renewal.pending': [],
          },
        },
      )
      expect(await resume(owner, 'second-only')).toMatchObject({ step: 'waiting_payment' })
      const { held } = await paidAndBack()

      expect(held._id).toBe(kept._id)
    })

    test('a payment settled by hand does not keep the customer from resuming', async () => {
      await retained()
      const before = (await sale()).simulated!.invoices.at(-1)!
      const cycle = { ...before.cycle, invoiceId: 'settled-by-hand' }
      const stripe = {
        ...cycle,
        orderId: (await sale())._id,
        customerId: (await sale()).session!.stripeCustomerId,
        quote: before.quote ?? (await sale()).quote,
        amountPaidMinor: 1,
        paidAt: clock,
        settlement: 'paid' as const,
        subscriptionActive: false,
      }

      await cloudCheckouts().updateOne(
        { teamId },
        { $push: { 'simulated.invoices': { ...before, cycle, stripe, payment: 'paid' } } },
      )
      await expect(resume(owner, 'not-settled')).rejects.toMatchObject({
        code: 'payment_confirming',
      })
      await cloudCheckouts().updateOne({ teamId }, { $set: { settledInvoices: [cycle.invoiceId] } })
      expect(await resume(owner, 'settled')).toMatchObject({ step: 'waiting_payment' })
      await paidAndBack()
    })

    test('the buyer left: the computer answers to the owner and works once paid', async () => {
      await retained()
      const before = await order()

      await member(buyer, { deletedAt: clock })
      await transferTeamComputers(teamId, id(buyer), id(owner), {
        actorUserId: id(buyer),
        via: 'team_leave',
      })
      await resume(other, 'after-leaving')
      const { held } = await paidAndBack()

      expect(held).toMatchObject({ machineId: before.machineId, deviceId: before.deviceId! })
      expect((await device()).box?.createdBy).toBe(id(owner))
    })

    test('without a handover, nobody works on the computer of somebody who left', async () => {
      await retained()
      await resume(other, 'no-handover')
      await act('approve')
      await passes(clock)
      expect(await stockDenial(await device())).toBeNull()
      await member(buyer, { deletedAt: clock })
      expect(await stockDenial(await device())).toBe('suspended')
    })

    test('the buyer deleted the account: the delivered order still reads and resumes', async () => {
      await retained()
      await member(buyer, { deletedAt: clock })
      await transferTeamComputers(teamId, id(buyer), id(owner), {
        actorUserId: id(buyer),
        via: 'team_leave',
      })
      for (const entry of MEXERICA_TEAM_DATA)
        if (entry.collection.startsWith('mexerica_cloud_')) await entry.eraseAccount?.(id(buyer))
      await users().deleteOne({ _id: buyer })
      await resume(owner, 'after-erasure')
      await paidAndBack()
    })

    test('two administrators at once open one page, and only its opener gets the link', async () => {
      await retained()
      const offer = await reviewed()
      const answers = await Promise.allSettled([
        resume(owner, 'owner-tab', offer),
        resume(other, 'other-tab', offer),
      ])

      expect(answers.map(({ status }) => status).sort((a, b) => a.localeCompare(b))).toEqual([
        'fulfilled',
        'rejected',
      ])
      expect(answers.find((answer) => answer.status === 'rejected')).toMatchObject({
        reason: { code: 'resume_in_progress' },
      })
      expect((await sale()).simulated?.invoices).toHaveLength(3)
    })

    test('a changed offer is shown, the old values are refused and the new ones hold from then on', async () => {
      await retained()
      const old = await reviewed()
      const written = async (kind: string) =>
        (await cloudHistory().find({ team: teamId }).sort({ _id: 1 }).toArray())
          .filter((entry) => entry.kind === kind)
          .map(({ paymentQuote }) => paymentQuote?.version ?? null)

      expect(await written('paid')).toEqual([1])
      expect(await written('renewed')).toEqual([])
      expect(await written('cancelled')).toHaveLength(1)
      expect(await written('kept')).toHaveLength(1)
      version = 2
      const current = await reviewed()

      expect(current).toMatchObject({ revision: '2', amountMinor: old.amountMinor + 2 })
      await expect(resume(other, 'old-values', old)).rejects.toMatchObject({
        code: 'quote_changed',
      })
      await resume(other, 'new-values', current)
      expect((await sale()).quote.version).toBe(1)
      await cloudCheckouts().updateOne({ teamId }, { $set: { 'resumeAttempt.status': 'pending' } })
      const { now, held } = await paidAndBack()

      expect(now.quote).toMatchObject({ version: 2, amountMinor: current.amountMinor })
      expect(held.quote).toEqual(now.quote)
      expect(now.renewal?.allocation.quote).toEqual(now.quote)
      const end = now.renewal!.cycle.periodEnd

      clock = end
      await act('renew')
      await act('approve')
      await passes(new Date(end.getTime() + 1_000))
      expect((await sale()).renewal).toMatchObject({ status: 'active' })
      expect((await sale()).renewal!.cycle.periodStart).toEqual(end)
      expect(await written('paid')).toEqual([1])
      expect(await written('resumed')).toEqual([2])
      expect(await written('plan_changed')).toEqual([2])
      expect(await written('renewed')).toEqual([2])
      expect(await written('cancelled')).toHaveLength(1)
    })

    test('a right payment whose plan is granted late still brings the computer back', async () => {
      await retained()
      const keepUntil = new Date(clock.getTime() + 24 * 60 * MINUTE)

      await cloudCheckouts().updateOne({ teamId }, { $set: { 'renewal.keepUntil': keepUntil } })
      await resume(other, 'granted-late')
      await act('approve')
      const granted = (value: boolean) =>
        cloudCheckouts().updateOne(
          { teamId },
          { $set: { 'simulated.invoices.$[last].autumn.granted': value } },
          { arrayFilters: [{ 'last.quote': { $exists: true } }] },
        )

      await granted(false)
      const paid = clock

      for (const minutes of [1, 45, 90]) await passes(new Date(paid.getTime() + minutes * MINUTE))
      const waiting = await sale()

      expect(waiting.renewal?.status).toBe('retained')
      expect(waiting.paymentReview).toBeUndefined()
      await granted(true)
      await passes(clock)
      expect((await sale()).renewal).toMatchObject({ status: 'active', review: false })
      expect(await stockDenial(await device())).toBeNull()
    })

    test('a late payment made for the new offer still reaches a person', async () => {
      await retained()
      version = 2
      await resume(other, 'paid-too-late')
      clock = new Date((await sale()).renewal!.keepUntil!.getTime() + MINUTE)
      await act('approve')
      await passes(clock)
      expect(await sale()).toMatchObject({
        paymentReview: 'payment_after_keep_until',
        quote: { version: 1 },
        renewal: { status: 'retained' },
      })
    })

    test('another number of computers needs support, and no approved offer opens nothing', async () => {
      await retained()
      units = 2
      await expect(resume(other, 'two-units')).rejects.toMatchObject({ code: 'needs_support' })
      units = 1
      const offer = await reviewed()

      sold = false
      expect(await readResumeOffer(teamId, settings, null)).toBeNull()
      await expect(resume(other, 'not-sold', offer)).rejects.toMatchObject({
        code: 'offer_unavailable',
      })
      expect((await sale()).resumeAttempt).toBeUndefined()
    })

    test('a page that opens too late is never payable, and the next attempt opens its own', async () => {
      await retained()
      let finish!: () => void
      const held = new Promise<void>((resolve) => {
        finish = resolve
      })
      let ended: Promise<unknown> | undefined
      const slow: SalePorts = {
        ...simulator.ports,
        attach: (intent, options) => {
          ended = held.then(() => simulator.ports.attach(intent, options))
          ended.catch(() => undefined)

          return ended as Promise<void>
        },
      }
      const offer = await reviewed()
      const before = (await sale()).simulated!.invoices.length

      await expect(
        resume(owner, 'slow', offer, { ...settings, salePorts: slow, attachTimeoutMs: 20 }),
      ).rejects.toMatchObject({ code: 'payment_page_timeout' })
      await expect(resume(other, 'too-soon', offer)).rejects.toMatchObject({
        code: 'resume_in_progress',
      })
      clock = new Date(clock.getTime() + 61_000)
      await resume(other, 'next', offer)
      const page = (await sale()).session!.checkoutId

      finish()
      await expect(ended!).rejects.toThrow()
      expect((await sale()).session!.checkoutId).toBe(page)
      expect((await sale()).simulated!.invoices).toHaveLength(before + 1)
    })

    test('a page of an attempt that lost its turn is not saved even without the signal', async () => {
      await retained()
      await resume(other, 'current')
      const page = (await sale()).session!.checkoutId
      const held = await order()
      const intent = {
        idempotencyKey: 'cloud:resume:lost',
        resume: { attemptKey: 'lost', payBefore: new Date(clock.getTime() + MINUTE) },
        attach: {
          customerId: teamId,
          planId: held.quote.planId,
          currency: held.quote.currency,
          redirectMode: 'always' as const,
          checkoutSessionParams: {
            clientReferenceId: held._id,
            subscriptionData: { metadata: { orderId: held._id } },
          },
        },
      }

      await expect(attachInTime(simulator.ports, intent)).rejects.toThrow()
      expect((await sale()).session!.checkoutId).toBe(page)
    })

    test.each(['not-an-address', 'refused@example.test'])(
      'each current administrator is written to once, and %s stops nobody',
      async (bad) => {
        await retained()
        await member(buyer, { role: 'VIEWER' })
        await users().updateOne({ _id: owner }, { $set: { email: bad } })
        await users().updateOne({ _id: other }, { $set: { language: 'pt-BR' } })
        const sent: string[] = []
        const write = () =>
          sendCloudRetentionEmails(simulator.ports, [10 * MINUTE], keepMs, clock, {
            send: async ({ to, subject }) => {
              if (to === bad) throw new Error('The provider refused it')
              sent.push(`${to} ${subject}`)
            },
          })

        await write()
        await write()
        expect(sent).toEqual([
          'person-2@example.test Seu computador e seus arquivos estão guardados',
        ])
        await users().updateOne({ _id: viewer }, { $set: { email: 'new-admin@example.test' } })
        await member(viewer, { role: 'ADMINISTRATOR' })
        await write()
        expect(sent).toHaveLength(2)
        expect(sent[1]).toStartWith('new-admin@example.test ')
      },
    )

    test('"notify me" forgets who no longer runs the team', async () => {
      await requestCloudNotifyMe(teamId, id(buyer), clock)
      await requestCloudNotifyMe(teamId, id(other), clock)
      await member(buyer, { deletedAt: clock })
      const sent: unknown[] = []

      await notifyAvailableCloudMachines(clock, {
        available: async () => true,
        send: async ({ to }) => {
          sent.push(to)
        },
      })
      expect(sent).toEqual(['person-2@example.test'])
      expect(await cloudNotifyMe().findOne({ userId: id(buyer) })).toBeNull()
    })
  },
)
