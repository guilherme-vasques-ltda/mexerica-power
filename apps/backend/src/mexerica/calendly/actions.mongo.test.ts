import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'

import { bookMeeting, cancelMeeting, rescheduleMeeting, setNoShow } from './actions'
import { fakeCalendly } from './calendly.fixture'
import { connectAccount } from './connect'
import { setAccountBot } from './connections'
import { calendlyConnections } from './store'
import { directChatDefaults } from '../google-calendar/direct-chat'

import { calendlyToolModule } from './tools'

import type { Owner } from './connections'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const BOT = 'calendly-actions-bot'
const saved = config.mexericaGoogleCalendar
const bot = { kind: 'bot' as const, botId: BOT }
const owner = (): Owner => ({ teamId, userId, membership: 0 })
const START = '2030-01-08T13:00:00Z'
const guest = { name: 'Bia Exemplo', email: 'bia@example.com', timezone: 'America/Sao_Paulo' }

let calendly: ReturnType<typeof fakeCalendly>
const deps = () => ({ fetch: calendly.fetch })

async function connected(effects: ('read' | 'create' | 'edit' | 'delete')[]) {
  const view = await connectAccount(owner(), calendly.addAccount('ana').key, deps())

  if (effects.length > 0) await setAccountBot(owner(), view.id, BOT, effects)

  return view.id
}

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: { code?: string }) => error.code ?? 'failed',
  )

// Real Mongo, never the default database; Calendly is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('a Bot acting on Calendly', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    config.mexericaGoogleCalendar = saved
    await closeDb()
  })

  beforeEach(async () => {
    config.mexericaGoogleCalendar = {
      ...saved,
      encryptionKey: 'b'.repeat(64),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'k1',
    }
    calendly = fakeCalendly()
    await calendlyConnections().deleteMany({})
    await agentConversations().deleteMany({ sessionId: BOT })
    await agentConversations().insertOne({
      sessionId: BOT,
      userId,
      teamId,
      avatar: '05-rembrandt',
      title: 'Agenda',
    } as never)
  })

  test('booking needs Create, uses only the person’s own event type and says who and when', async () => {
    const id = await connected(['read'])
    const input = { accountId: id, eventTypeId: 'ET-ana', start: START, invitee: guest }

    expect(await code(bookMeeting(owner(), input, bot, deps()))).toBe('calendly_not_allowed')
    expect(calendly.booked).toHaveLength(0)
    await setAccountBot(owner(), id, BOT, ['read', 'create'])
    const { booked } = await bookMeeting(owner(), input, bot, deps())

    expect(booked).toMatchObject({
      start: '2030-01-08T13:00:00.000Z',
      invitee: { email: 'bia@example.com' },
    })
    expect(calendly.booked[0]!.body).toMatchObject({
      event_type: 'https://api.calendly.com/event_types/ET-ana',
      invitee: guest,
    })
    expect(
      await code(bookMeeting(owner(), { ...input, eventTypeId: 'ET-outra' }, bot, deps())),
    ).toBe('calendly_item_not_found')
    expect(
      await code(bookMeeting(owner(), { ...input, start: '2020-01-01T00:00:00Z' }, bot, deps())),
    ).toBe('invalid_request')
    expect(calendly.booked).toHaveLength(1)
  })

  test('the daily booking limit becomes an answer that offers a link instead', async () => {
    const id = await connected(['read', 'create'])

    calendly.limit.bookingsLeft = 0
    const result = await calendlyToolModule({
      enabled: () => true,
      source: async () => ({ sessionId: BOT, userId, teamId }),
      direct: { ...directChatDefaults(), humanTurn: async () => true, member: async () => true },
      membership: async () => 0,
      calendly: deps(),
    }).handlers({
      userId,
      teamId,
      sessionId: BOT,
      turnKey: 'turn-1',
      turnOrigin: 'user',
      locale: 'pt-BR',
    }).calendly_book!({ accountId: id, eventTypeId: 'ET-ana', start: START, invitee: guest })

    expect(result.isError).toBe(true)
    expect(JSON.stringify(result)).toContain('calendly_booking_limit')
    expect(JSON.stringify(result)).toContain('calendly_single_use_link')
    expect(calendly.booked).toHaveLength(0)
  })

  test('cancelling needs Delete, keeps to the account’s own meetings and happens once', async () => {
    const id = await connected(['read', 'create', 'edit'])
    const input = { accountId: id, eventId: 'E1-ana', reason: 'Imprevisto' }

    expect(await code(cancelMeeting(owner(), input, bot, deps()))).toBe('calendly_not_allowed')
    await setAccountBot(owner(), id, BOT, ['read', 'delete'])
    expect(await code(cancelMeeting(owner(), { ...input, eventId: 'E1-outra' }, bot, deps()))).toBe(
      'calendly_item_not_found',
    )
    const { canceled } = await cancelMeeting(owner(), input, bot, deps())

    expect(canceled.status).toBe('canceled')
    expect(calendly.canceled.has('E1-ana')).toBe(true)
    expect(calendly.calls.find((call) => call.path.endsWith('/cancellation'))?.body).toEqual({
      reason: 'Imprevisto',
    })
    expect(await code(cancelMeeting(owner(), input, bot, deps()))).toBe('calendly_already_canceled')
  })

  test('rescheduling needs Edit, books the new time first and only then cancels the old one', async () => {
    const id = await connected(['read', 'create', 'delete'])
    const input = { accountId: id, eventId: 'E1-ana', start: START }

    expect(await code(rescheduleMeeting(owner(), input, bot, deps()))).toBe('calendly_not_allowed')
    await setAccountBot(owner(), id, BOT, ['read', 'edit'])
    calendly.limit.endlessInvitees = true
    expect(await code(rescheduleMeeting(owner(), input, bot, deps()))).toBe(
      'calendly_reschedule_link_only',
    )
    expect(calendly.booked).toHaveLength(0)
    expect(calendly.canceled.size).toBe(0)
    calendly.limit.endlessInvitees = false
    calendly.limit.bookingsLeft = 0
    expect(await code(rescheduleMeeting(owner(), input, bot, deps()))).toBe(
      'calendly_booking_limit',
    )
    expect(calendly.canceled.has('E1-ana')).toBe(false)
    calendly.limit.bookingsLeft = 5
    const moved = await rescheduleMeeting(owner(), input, bot, deps())

    expect(moved.oldCanceled).toBe(true)
    expect(moved.booked.invitee.email).toBe('ana@example.com')
    expect(calendly.canceled.has('E1-ana')).toBe(true)
    const order = calendly.calls.filter((call) => call.method === 'POST').map((call) => call.path)

    expect(order.indexOf('/invitees')).toBeLessThan(
      order.indexOf('/scheduled_events/E1-ana/cancellation'),
    )
  })

  test('marking a guest absent needs Edit, and the mark can be removed', async () => {
    const id = await connected(['read'])
    const input = { accountId: id, eventId: 'E1-ana', inviteeId: 'I1', noShow: true }

    expect(await code(setNoShow(owner(), input, bot, deps()))).toBe('calendly_not_allowed')
    await setAccountBot(owner(), id, BOT, ['read', 'edit'])
    expect((await setNoShow(owner(), input, bot, deps())).invitee.noShow).toBe(true)
    expect(calendly.noShows.size).toBe(1)
    expect(await code(setNoShow(owner(), { ...input, inviteeId: 'I9' }, bot, deps()))).toBe(
      'calendly_item_not_found',
    )
    expect(
      (await setNoShow(owner(), { ...input, noShow: false }, bot, deps())).invitee.noShow,
    ).toBe(false)
    expect(calendly.noShows.size).toBe(0)
  })
})
