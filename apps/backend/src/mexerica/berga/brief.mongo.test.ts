import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { users } from '@/lib/identity/shared'
import { personalCredentials } from '@/models'

import { bergaBrief, updateBergaBrief } from './brief'
import { noteBergaComposioEvent, noteBergaResourceEvent } from './brief-signals'
import { briefPreferences, briefSignals, setupBriefIndexes } from './brief-store'

import type { BriefOptions } from './brief'
import type { BriefDeps } from './brief-types'
import type { AgentConversation } from '@/lib/agent/db'
import type { PullHealth } from '@/lib/agent/github-pull-health'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { ComposioTriggerEvent } from '@/lib/composio-triggers'
import type { PersonalCredential } from '@/models/personal-credentials'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const alice = new ObjectId().toHexString()
const bob = new ObjectId().toHexString()
const aliceScope = { teamId: team, userId: alice }
const bobScope = { teamId: team, userId: bob }
const account = 'ca_alice'
// 14:00 in São Paulo, outside the default quiet hours.
const t0 = new Date('2099-12-11T17:00:00Z')
const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000)
const aliceSession = `berga-brief-${team}-alice`
const language = 'pt-BR'
const noGit: Partial<BriefDeps> = { gitResource: () => Promise.resolve(null) }

async function credentialFor(userId: string, teamId: string) {
  const _id = new ObjectId()

  await personalCredentials().insertOne({
    _id,
    userId,
    teamId,
    composioAccountId: account,
  } as unknown as PersonalCredential)

  return String(_id)
}

async function triggerFor(
  userId: string,
  event: ComposioTriggerEvent,
  config: Record<string, number | string> = {},
  name = 'Agenda',
): Promise<AgentTrigger> {
  const trigger: AgentTrigger = {
    _id: new ObjectId(),
    userId,
    teamId: team,
    name,
    triggerType: 'composio',
    composio: {
      event,
      credentialId: await credentialFor(userId, team),
      connectedAccountId: account,
      config,
      triggerInstanceId: `ti_${new ObjectId().toHexString()}`,
    },
    targetSessionId: aliceSession,
    messageTemplate: '',
    enabled: true,
    createdAt: t0,
    updatedAt: t0,
  }

  await agentTriggers().insertOne(trigger)

  return trigger
}

const calendarOn = (scope = aliceScope) =>
  updateBergaBrief(scope, { preferences: { calendar: true } }, { language, now: t0, deps: noGit })

const event = (name: ComposioTriggerEvent, ids: Record<string, string>) => ({
  event: name,
  ...ids,
})

const briefAt = (minutes: number, scope = aliceScope, deps: Partial<BriefDeps> = noGit) =>
  bergaBrief(scope, { language, now: at(minutes), deps })

const meetings = async (minutes: number) =>
  (await briefAt(minutes)).items.filter((item) => item.source === 'calendar')

const meetingTitled = async (minutes: number, title: string) =>
  (await meetings(minutes)).find((item) => item.title === title)

describe.skipIf(!mongoEnabled)('BERGA brief in Mongo', () => {
  beforeAll(async () => {
    await connectDb()
    await setupBriefIndexes()
    await agentConversations().insertOne({
      sessionId: aliceSession,
      userId: alice,
      teamId: team,
      title: 'Agenda',
      firstMessage: '',
      messageCount: 0,
      createdAt: t0,
      lastActiveAt: t0,
    })
  })

  afterAll(async () => {
    for (const teamId of [team, otherTeam]) {
      await briefSignals().deleteMany({ teamId })
      await briefPreferences().deleteMany({ teamId })
      await agentTriggers().deleteMany({ teamId })
      await personalCredentials().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
    }
    await closeDb()
  })

  test('nothing is kept from a source the person did not opt into', async () => {
    const soon = await triggerFor(alice, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 15,
    })

    await noteBergaComposioEvent(
      soon,
      event('google-calendar.event_starting_soon', { event_id: 'no-consent' }),
      t0,
    )
    expect(await briefSignals().countDocuments(aliceScope)).toBe(0)
    const brief = await briefAt(0)

    expect(brief.preferences.calendar).toBe(false)
    expect(brief.preferencesSaved).toBe(false)
    expect(brief.sources.calendar).toBe('off')
    await agentTriggers().deleteOne({ _id: soon._id })
  })

  test('T-15 and T-4 alerts of one meeting share one card, deduplicated', async () => {
    await calendarOn()
    const fifteen = await triggerFor(alice, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 15,
    })
    const four = await triggerFor(alice, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 4,
    })
    const payload = event('google-calendar.event_starting_soon', {
      event_id: 'm1',
      calendar_id: 'primary',
    })

    await noteBergaComposioEvent(fifteen, payload, t0)
    // A redelivery and the other Trigger's alert confirm the same start.
    await noteBergaComposioEvent(fifteen, payload, at(0.5))
    await noteBergaComposioEvent(four, payload, at(11))

    const docs = await briefSignals()
      .find({ ...aliceScope, source: 'calendar' })
      .toArray()

    expect(docs).toHaveLength(1)
    expect([...(docs[0]?.leads ?? [])].sort((a, b) => a - b)).toEqual([4, 15])
    const early = await meetings(1)

    expect(early).toHaveLength(1)
    expect(early[0]).toMatchObject({ kind: 'meeting', urgent: false, sessionId: aliceSession })
    expect(early[0]?.title).toBe('Reunião às 14:15')
    expect(early[0]?.suggestion).toContain('pauta')
    expect(early[0]?.detail).toContain('pauta')
    const late = await meetings(12)

    expect(late[0]).toMatchObject({ urgent: true, held: false })
    expect(late[0]?.suggestion).toBeUndefined()
    expect(late[0]?.id).not.toBe(early[0]?.id)
    expect((await briefAt(12)).interrupt).toBe(true)
    expect(await meetings(15)).toHaveLength(0)

    // Focus holds the alert: listed, never interrupting.
    await updateBergaBrief(
      aliceScope,
      { preferences: { focus: true } },
      { language, now: t0, deps: noGit },
    )
    expect((await meetings(12))[0]).toMatchObject({ urgent: false, held: true })
    await updateBergaBrief(
      aliceScope,
      { preferences: { focus: false } },
      { language, now: t0, deps: noGit },
    )

    // Dismissing the T-15 card does not hide the T-4 one.
    await updateBergaBrief(
      aliceScope,
      { dismissId: early[0]!.id },
      { language, now: at(1), deps: noGit },
    )
    expect(await meetings(1)).toHaveLength(0)
    expect(await meetings(12)).toHaveLength(1)
  })

  test('a reschedule voids the old time and a cancellation silences late alerts', async () => {
    await briefSignals().deleteMany({ ...aliceScope, source: 'calendar' })
    const soon = await triggerFor(alice, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 15,
    })
    const updated = await triggerFor(alice, 'google-calendar.event_updated')
    const canceled = await triggerFor(alice, 'google-calendar.event_canceled')
    const ids = { event_id: 'm2' }

    await noteBergaComposioEvent(soon, event('google-calendar.event_starting_soon', ids), t0)
    await noteBergaComposioEvent(updated, event('google-calendar.event_updated', ids), at(2))
    let cards = (await meetings(3)).filter((item) => item.id.includes('changed'))

    expect(cards).toHaveLength(1)
    expect(cards[0]?.urgent).toBe(false)
    // The old start would have been imminent now; it is gone.
    expect((await meetings(12)).some((item) => item.title.startsWith('Reunião em'))).toBe(false)

    // The new start arrives as a new alert.
    await noteBergaComposioEvent(soon, event('google-calendar.event_starting_soon', ids), at(30))
    cards = await meetings(31)
    expect(cards.some((item) => item.title === 'Reunião às 14:45')).toBe(true)

    await noteBergaComposioEvent(canceled, event('google-calendar.event_canceled', ids), at(32))
    await noteBergaComposioEvent(soon, event('google-calendar.event_starting_soon', ids), at(33))
    expect((await meetings(34)).some((item) => item.title === 'Reunião às 14:45')).toBe(false)
    expect((await briefSignals().findOne({ ...aliceScope, key: `cal:${account}:m2` }))?.kind).toBe(
      'meeting_canceled',
    )
  })

  test('late reminders resume a private, revisioned agenda after a lost response', async () => {
    const scope = { teamId: team, userId: new ObjectId().toHexString() }
    const first = await triggerFor(scope.userId, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 15,
    })
    const second = await triggerFor(scope.userId, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 4,
    })
    const payload = event('google-calendar.event_starting_soon', { event_id: 'agenda' })
    const meetingPrep = () => Promise.resolve({ bullets: ['Decisão anterior'] })
    const options = (minute: number) =>
      ({ now: at(minute), language, deps: { ...noGit, meetingPrep } }) as const
    const signal = () => briefSignals().findOne({ ...scope, key: `cal:${account}:agenda` })

    await calendarOn(scope)
    await updateBergaBrief(scope, { preferences: { timeZone: 'America/Phoenix' } }, options(0))
    await noteBergaComposioEvent(first, payload, t0)
    const early = (await bergaBrief(scope, options(1))).items.find(
      (item) => item.kind === 'meeting',
    )!
    const id = early.meetingAgenda!.id
    const action = (payload: Record<string, unknown>, minute = 1, owner = scope) =>
      updateBergaBrief(owner, { meetingAgenda: { id, ...payload } }, options(minute))

    expect(early.meetingAgenda).toMatchObject({ ready: false, label: 'Preparar pauta' })
    expect(early.title).toBe('Reunião às 10:15')
    await updateBergaBrief(scope, { openedId: early.id }, options(1))
    expect((await signal())?.agenda).toBeUndefined()
    await expect(action({ intent: 'open' })).rejects.toMatchObject({ status: 404 })

    const replies = await Promise.all([
      action({ intent: 'prepare' }),
      action({ intent: 'prepare' }),
    ])

    for (const reply of replies)
      expect(reply.meetingAgendaDraft).toMatchObject({
        id,
        revision: 1,
        body: '• Decisão anterior',
      })
    expect((await signal())?.agenda?.revision).toBe(1)
    const saved = { intent: 'save', revision: 1, body: 'Minha pauta revisada' }

    await action(saved)
    expect((await action(saved)).meetingAgendaDraft).toMatchObject({
      id,
      revision: 2,
      body: saved.body,
    })
    const clash = await action({ ...saved, body: 'Edição em outro aparelho' })

    expect(clash.meetingAgendaDraft).toMatchObject({
      revision: 2,
      body: saved.body,
      conflict: expect.any(String),
    })
    expect(await agentConversations().countDocuments(scope)).toBe(0)
    // A late redelivery and a T-4 alert arriving at 10:14 disagree with the 10:15 estimate.
    await noteBergaComposioEvent(first, payload, at(13.5))
    await noteBergaComposioEvent(second, payload, at(14))
    const lateAt = 14.5
    const late = (await bergaBrief(scope, options(lateAt))).items.find(
      (item) => item.kind === 'meeting',
    )!

    expect(late.id).not.toBe(early.id)
    expect(late.meetingAgenda).toMatchObject({ id, ready: true, label: 'Abrir pauta' })
    expect((await bergaBrief(scope, options(lateAt))).meetingAgendaDraft).toBeUndefined()
    await updateBergaBrief(
      scope,
      { preferences: { timeZone: 'America/New_York' } },
      options(lateAt),
    )
    const reopened = await action({ intent: 'open' }, lateAt)

    expect(reopened.meetingAgendaDraft).toMatchObject({
      id,
      revision: 2,
      body: saved.body,
      estimate: expect.stringContaining('12:15'),
    })
    await expect(action({ intent: 'open' }, lateAt, bobScope)).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      action({ intent: 'open' }, lateAt, { ...scope, teamId: otherTeam }),
    ).rejects.toMatchObject({ status: 404 })

    await personalCredentials().deleteOne({ _id: new ObjectId(second.composio!.credentialId) })
    await expect(action({ intent: 'open' }, lateAt)).rejects.toMatchObject({ status: 404 })
    const replacement = await triggerFor(scope.userId, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 4,
    })

    await noteBergaComposioEvent(replacement, payload, at(14.75))
    const newOffer = (await bergaBrief(scope, options(15))).items.find(
      (item) => item.kind === 'meeting',
    )!.meetingAgenda

    expect(newOffer?.id).not.toBe(id)
    expect(newOffer?.ready).toBe(false)
    await expect(action({ intent: 'open' }, 15)).rejects.toMatchObject({ status: 404 })
    await updateBergaBrief(scope, { preferences: { calendar: false } }, options(15))
    expect(await signal()).toBeNull()
    await calendarOn(scope)
    await expect(action({ intent: 'open' }, 15)).rejects.toMatchObject({ status: 404 })
  })

  test('a new announcement, cancellation or unknown start cannot resume an old agenda', async () => {
    const scope = { teamId: team, userId: new ObjectId().toHexString() }
    const soon = await triggerFor(scope.userId, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 15,
    })
    const changed = await triggerFor(scope.userId, 'google-calendar.event_updated')
    const canceled = await triggerFor(scope.userId, 'google-calendar.event_canceled')
    const unknown = await triggerFor(scope.userId, 'google-calendar.event_starting_soon')
    const eventId = { event_id: 'agenda-rescheduled' }
    const payload = event('google-calendar.event_starting_soon', eventId)
    const options = (minute: number): BriefOptions => ({ now: at(minute), language, deps: noGit })
    const offer = async (minute: number) =>
      (await bergaBrief(scope, options(minute))).items.find((item) => item.kind === 'meeting')
        ?.meetingAgenda
    const prepare = (id: string, minute: number, deps = noGit) =>
      updateBergaBrief(
        scope,
        { meetingAgenda: { id, intent: 'prepare' } },
        { ...options(minute), deps },
      )

    await calendarOn(scope)
    await noteBergaComposioEvent(unknown, payload, t0)
    expect(await offer(1)).toBeUndefined()
    await noteBergaComposioEvent(soon, payload, at(1))
    const old = (await offer(2))!.id

    await prepare(old, 2)
    await noteBergaComposioEvent(changed, event('google-calendar.event_updated', eventId), at(3))
    await expect(prepare(old, 4)).rejects.toMatchObject({ status: 404 })
    await noteBergaComposioEvent(soon, payload, at(4))
    const next = (await offer(5))!

    expect(next.id).not.toBe(old)
    expect(next.ready).toBe(false)
    await expect(
      prepare(next.id, 5, {
        ...noGit,
        meetingPrep: async () => {
          await noteBergaComposioEvent(
            canceled,
            event('google-calendar.event_canceled', eventId),
            at(5),
          )

          return { bullets: ['Só eu'] }
        },
      }),
    ).rejects.toMatchObject({ status: 404 })
    await noteBergaComposioEvent(soon, payload, at(6))
    expect(await offer(7)).toBeUndefined()
    const row = await briefSignals().findOne({
      ...scope,
      key: `cal:${account}:${eventId.event_id}`,
    })

    expect(row?.kind).toBe('meeting_canceled')
    expect(row?.agenda).toBeUndefined()
  })

  test('a card drops once its Trigger or credential is gone, and says when paused', async () => {
    const soon = await triggerFor(alice, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 30,
    })

    await noteBergaComposioEvent(
      soon,
      event('google-calendar.event_starting_soon', { event_id: 'm3' }),
      t0,
    )

    expect(await meetingTitled(1, 'Reunião às 14:30')).toBeDefined()
    await agentTriggers().updateOne({ _id: soon._id }, { $set: { enabled: false } })
    expect((await meetingTitled(1, 'Reunião às 14:30'))?.unverified.join(' ')).toContain('pausado')
    await personalCredentials().deleteOne({ _id: new ObjectId(soon.composio!.credentialId) })
    expect(await meetingTitled(1, 'Reunião às 14:30')).toBeUndefined()
  })

  test('mail counts each message once and claims nothing about its content', async () => {
    await updateBergaBrief(
      aliceScope,
      { preferences: { email: true } },
      { language, now: t0, deps: noGit },
    )
    const bills = await triggerFor(alice, 'gmail.new_message', {}, 'Faturas')

    await noteBergaComposioEvent(bills, event('gmail.new_message', { message_id: 'x1' }), t0)
    await noteBergaComposioEvent(bills, event('gmail.new_message', { message_id: 'x1' }), at(1))
    let mail = (await briefAt(2)).items.filter((item) => item.source === 'email')

    expect(mail).toHaveLength(1)
    expect(mail[0]?.title).toBe('1 e-mail novo em “Faturas”')
    expect(mail[0]?.unverified.join(' ')).toContain('vencimento')
    await updateBergaBrief(
      aliceScope,
      { dismissId: mail[0]!.id },
      { language, now: at(2), deps: noGit },
    )
    expect((await briefAt(2)).items.filter((item) => item.source === 'email')).toHaveLength(0)

    await noteBergaComposioEvent(bills, event('gmail.new_message', { message_id: 'x2' }), at(3))
    mail = (await briefAt(4)).items.filter((item) => item.source === 'email')
    expect(mail[0]?.title).toBe('2 e-mails novos em “Faturas”')
    // No serialized content of the event is kept.
    const doc = await briefSignals().findOne({ ...aliceScope, source: 'email' })

    expect(Object.keys(doc ?? {})).not.toContain('subject')
    expect(doc?.messageIds).toEqual(['x1', 'x2'])
  })

  test('nobody else sees or dismisses another person’s cards', async () => {
    const own = await briefAt(1)
    const id = own.items.find((item) => item.id.startsWith('s.'))!.id

    await calendarOn(bobScope)
    expect((await briefAt(1, bobScope)).items.filter((item) => item.id.startsWith('s.'))).toEqual(
      [],
    )
    expect(
      (await briefAt(1, { teamId: otherTeam, userId: alice })).items.filter((item) =>
        item.id.startsWith('s.'),
      ),
    ).toEqual([])
    await expect(
      updateBergaBrief(bobScope, { dismissId: id }, { language, now: at(1) }),
    ).rejects.toThrow('Brief item not found')
    expect((await briefAt(1)).items.some((item) => item.id === id)).toBe(true)
  })

  test('turning a source off removes what it left and rejects unknown fields', async () => {
    await expect(
      updateBergaBrief(aliceScope, { preferences: { calendar: true, slack: true } }),
    ).rejects.toThrow()
    await expect(
      updateBergaBrief(aliceScope, { preferences: { timeZone: 'X/Y' } }),
    ).rejects.toThrow()
    const brief = await updateBergaBrief(
      aliceScope,
      { preferences: { calendar: false, quietStart: 60, quietEnd: 300 } },
      { language, now: t0, deps: noGit },
    )

    expect(brief.preferences).toMatchObject({
      calendar: false,
      email: true,
      quietStart: 60,
      quietEnd: 300,
    })
    expect(brief.preferencesSaved).toBe(true)
    expect(await briefSignals().countDocuments({ ...aliceScope, source: 'calendar' })).toBe(0)
    expect(await briefSignals().countDocuments({ ...aliceScope, source: 'email' })).toBe(1)
  })

  test('GitHub events of one PR make one card, recovered once, blocked again as new', async () => {
    const scope = { teamId: otherTeam, userId: alice }
    const conversation = { sessionId: 'git-session', userId: alice, teamId: otherTeam }
    const resource = { key: 'github/1/2/3', provider: 'github' as const }
    let current: { title: string; state: string; health: PullHealth | null } = {
      title: 'PR #3',
      state: 'open',
      health: 'checks_failed',
    }
    const deps: Partial<BriefDeps> = {
      gitResource: () => Promise.resolve(current),
      ownSessions: () => Promise.resolve(new Set(['git-session'])),
    }

    await noteBergaResourceEvent(conversation, { ...resource, health: 'checks_failed' }, t0)
    expect(await briefSignals().countDocuments(scope)).toBe(0)
    await updateBergaBrief(scope, { preferences: { git: true } }, { language, now: t0, deps })
    for (const minute of [0, 1, 2])
      await noteBergaResourceEvent(
        conversation,
        { ...resource, health: 'checks_failed' },
        at(minute),
      )
    expect(await briefSignals().countDocuments(scope)).toBe(1)
    let git = (await bergaBrief(scope, { language, now: at(3), deps })).items.filter((i) =>
      i.kind.startsWith('git_'),
    )

    expect(git).toHaveLength(1)
    expect(git[0]).toMatchObject({ kind: 'git_blocked', sessionId: 'git-session' })
    const blockedId = git[0]!.id

    await updateBergaBrief(scope, { dismissId: blockedId }, { language, now: at(3), deps })
    current = { ...current, health: null }
    await noteBergaResourceEvent(conversation, { ...resource, health: null }, at(4))
    git = (await bergaBrief(scope, { language, now: at(5), deps })).items.filter((i) =>
      i.kind.startsWith('git_'),
    )
    expect(git[0]?.kind).toBe('git_recovered')

    current = { ...current, health: 'checks_failed' }
    await noteBergaResourceEvent(conversation, { ...resource, health: 'checks_failed' }, at(6))
    git = (await bergaBrief(scope, { language, now: at(7), deps })).items.filter((i) =>
      i.kind.startsWith('git_'),
    )
    expect(git[0]?.kind).toBe('git_blocked')
    expect(git[0]?.id).not.toBe(blockedId)
  })

  test('a consented source that cannot watch says so instead of “all clear”', async () => {
    const brief = await updateBergaBrief(
      bobScope,
      { preferences: { email: true } },
      { language, now: t0 },
    )

    expect(brief.sources.email).toBe('no_trigger')
    expect(brief.items.some((item) => item.id === 'source.email.no_trigger')).toBe(true)
  })

  test('an app that does not say its language gets the one saved in the account', async () => {
    const user = new ObjectId()
    const scope = { teamId: team, userId: user.toHexString() }
    const deps = { ...noGit, decisions: () => Promise.resolve({ count: 2, latest: t0 }) }
    const title = async (options: { language?: 'ja' }) =>
      (await bergaBrief(scope, { ...options, now: t0, deps })).items[0]?.title

    expect(await title({})).toBe('2 decisions are waiting for you')
    await users().insertOne({
      _id: user,
      email: `${String(user)}@example.test`,
      language: 'de',
    } as never)
    expect(await title({})).toBe('2 Entscheidungen warten auf dich')
    expect(await title({ language: 'ja' })).toBe('2件の判断があなたを待っています')
    await users().deleteOne({ _id: user })
  })

  test('summary of visible Tasks, open decisions and an adaptive cadence', async () => {
    const scope = { teamId: team, userId: bob }
    const task = (id: string, userId: string, status: string, extra = {}) => ({
      sessionId: `${team}-${id}`,
      userId,
      teamId: team,
      title: id,
      firstMessage: '',
      messageCount: 0,
      createdAt: t0,
      lastActiveAt: t0,
      taskReport: { id, status, summary: 'private', at: at(-60) },
      ...extra,
    })

    await agentConversations().insertMany([
      task('own-blocked', bob, 'blocked'),
      task('own-done', bob, 'done'),
      task('alice-private', alice, 'failed'),
      task('archived', bob, 'waiting', { archivedAt: t0 }),
      {
        ...task('asks', bob, 'waiting'),
        inputRequests: [
          { id: 'q1', askedAt: at(-5), status: 'open' },
          { id: 'q2', askedAt: at(-4), status: 'open', snoozedUntil: at(600) },
        ],
      },
      {
        ...task('alice-asks', alice, 'waiting'),
        inputRequests: [{ id: 'q3', askedAt: at(-3), status: 'open' }],
      },
    ] as never[])
    const deps = { ...noGit, ownSessions: () => Promise.resolve(new Set<string>()) }
    let brief = await bergaBrief(scope, { language, now: t0, deps })
    const digest = brief.items.find((item) => item.kind === 'digest')

    expect(digest?.detail).toBe(
      'Bloqueados: 1 · Aguardando: 1 · Concluídos: 1 · Prontos e concluídos contam as últimas 24 h.',
    )
    expect(digest?.detail).not.toContain('private')
    expect(brief.items.find((item) => item.kind === 'decisions')?.title).toBe(
      '1 decisão aguarda você',
    )

    // Day 1 set aside, day 2 never acted on: the third summary waits two days.
    await updateBergaBrief(scope, { dismissId: digest!.id }, { language, now: t0, deps })
    brief = await bergaBrief(scope, { language, now: at(24 * 60), deps })
    expect(brief.items.some((item) => item.kind === 'digest')).toBe(true)
    brief = await bergaBrief(scope, { language, now: at(48 * 60), deps })
    expect(brief.cadence).toEqual({ everyDays: 2, ignored: 2 })
    expect(brief.items.some((item) => item.kind === 'digest')).toBe(false)
    brief = await bergaBrief(scope, { language, now: at(72 * 60), deps })
    const third = brief.items.find((item) => item.kind === 'digest')

    expect(third).toBeDefined()
    // Opening it resets the cadence.
    brief = await updateBergaBrief(
      scope,
      { openedId: third!.id },
      { language, now: at(72 * 60), deps },
    )
    expect(brief.cadence).toEqual({ everyDays: 1, ignored: 0 })
    expect(brief.items.some((item) => item.kind === 'digest')).toBe(false)
  })

  test('the summary warns before each slower pace, and the daily choice holds until undone', async () => {
    const scope = { teamId: team, userId: new ObjectId().toHexString() }
    const deps: Partial<BriefDeps> = {
      ...noGit,
      tasks: () => Promise.resolve({ waiting: 1, blocked: 0, failed: 0, ready: 0, done: 0 }),
      decisions: () => Promise.resolve({ count: 1, latest: t0 }),
    }
    const on = (day: number): BriefOptions => ({ language, now: at(day * 24 * 60), deps })
    const read = async (day: number) => {
      const brief = await bergaBrief(scope, on(day))

      // What waits for the person shows every day, whatever the summary's pace.
      expect(brief.items.some((item) => item.kind === 'decisions')).toBe(true)

      return brief.items.find((item) => item.kind === 'digest')
    }

    const first = await read(0)

    expect(first?.detail).not.toContain('Se você não abrir')
    expect(first).not.toHaveProperty('keepDaily')

    const warned = await read(1)

    expect(warned?.detail).toContain('Se você não abrir este resumo, o próximo chega em 2 dias.')
    expect(warned?.keepDaily).toBe(true)
    expect(await read(2)).toBeUndefined()
    expect((await read(3))?.detail).toContain('o próximo chega em 4 dias.')
    expect(await read(6)).toBeUndefined()
    expect((await read(7))?.detail).toContain('o próximo chega em 7 dias.')
    expect(await read(13)).toBeUndefined()

    const weekly = await read(14)

    expect(weekly?.detail).toContain('Chega a cada 7 dias porque os últimos não foram abertos.')
    expect(weekly?.keepDaily).toBe(true)

    const kept = await updateBergaBrief(scope, { preferences: { keepDaily: true } }, on(14))

    expect(kept.preferences.keepDaily).toBe(true)
    expect(kept.cadence).toEqual({ everyDays: 1, ignored: 0 })
    expect(kept.items.find((item) => item.kind === 'digest')).not.toHaveProperty('keepDaily')
    for (const day of [15, 16, 17, 18, 19]) {
      const daily = await read(day)

      expect(daily).toBeDefined()
      expect(daily).not.toHaveProperty('keepDaily')
    }

    // Undone: the count starts again, with the warning before the first slower pace.
    const undone = await updateBergaBrief(scope, { preferences: { keepDaily: false } }, on(19))

    expect(undone.cadence).toEqual({ everyDays: 1, ignored: 0 })
    expect((await read(20))?.keepDaily).toBe(true)
    expect(await read(21)).toBeUndefined()
    expect(await read(22)).toBeDefined()
  })

  test('a guaranteed invoice filter suggests checking renewal and deadline, per config revision', async () => {
    const scope = { teamId: team, userId: new ObjectId().toHexString() }

    await updateBergaBrief(
      scope,
      { preferences: { email: true } },
      { language, now: t0, deps: noGit },
    )
    const bills = await triggerFor(
      scope.userId,
      'gmail.new_message',
      { query: 'subject:fatura' },
      'Contas',
    )
    const loose = await triggerFor(
      scope.userId,
      'gmail.new_message',
      { query: '-subject:fatura' },
      'Outros',
    )

    await noteBergaComposioEvent(bills, event('gmail.new_message', { message_id: 'f1' }), t0)
    await noteBergaComposioEvent(loose, event('gmail.new_message', { message_id: 'o1' }), t0)
    const mail = async () =>
      (await bergaBrief(scope, { language, now: at(1), deps: noGit })).items.filter(
        (i) => i.kind === 'mail',
      )
    const [billCard, otherCard] = [
      (await mail()).find((item) => item.title.includes('Contas')),
      (await mail()).find((item) => item.title.includes('Outros')),
    ]

    expect(billCard?.suggestion).toContain('renovação')
    expect(billCard?.detail).toContain('prazo')
    expect(billCard?.detail).not.toMatch(/R\$|deve pagar|vence em/u)
    expect(billCard?.unverified.join(' ')).toContain('Valor')
    expect(otherCard?.suggestion).toBeUndefined()

    // An edited Trigger no longer vouches for what the old query guaranteed.
    await agentTriggers().updateOne({ _id: bills._id }, { $set: { configRevision: 2 } })
    const edited = (await mail()).find((item) => item.title.includes('Contas'))

    expect(edited).toBeDefined()
    expect(edited?.suggestion).toBeUndefined()
  })

  test('past cards are filtered before the TTL monitor removes them', async () => {
    const scope = { teamId: team, userId: new ObjectId().toHexString() }

    await updateBergaBrief(
      scope,
      { preferences: { calendar: true } },
      { language, now: t0, deps: noGit },
    )
    const soon = await triggerFor(scope.userId, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 30,
    })

    await noteBergaComposioEvent(
      soon,
      event('google-calendar.event_starting_soon', { event_id: 'ttl' }),
      t0,
    )
    const cards = async () =>
      (await bergaBrief(scope, { language, now: at(1), deps: noGit })).items.filter(
        (i) => i.kind === 'meeting',
      )

    expect(await cards()).toHaveLength(1)
    await briefSignals().updateOne(
      { ...scope, key: `cal:${account}:ttl` },
      { $set: { expiresAt: at(0.5) } },
    )
    expect(await cards()).toHaveLength(0)
    // A new alert does not inherit the expired card's state.
    await briefSignals().updateOne(
      { ...scope, key: `cal:${account}:ttl` },
      { $set: { kind: 'meeting_canceled' } },
    )
    await noteBergaComposioEvent(
      soon,
      event('google-calendar.event_starting_soon', { event_id: 'ttl' }),
      at(2),
    )
    expect(await cards()).toHaveLength(1)
  })

  test('a card links only an active, private conversation of its owner in the team', async () => {
    const scope = { teamId: team, userId: new ObjectId().toHexString() }
    const sessionId = `berga-brief-${scope.userId}`

    await agentConversations().insertOne({
      sessionId,
      userId: scope.userId,
      teamId: team,
      title: 'Bot',
      firstMessage: '',
      messageCount: 0,
      createdAt: t0,
      lastActiveAt: t0,
    })
    await updateBergaBrief(
      scope,
      { preferences: { calendar: true } },
      { language, now: t0, deps: noGit },
    )
    const soon = {
      ...(await triggerFor(scope.userId, 'google-calendar.event_starting_soon', {
        minutesBeforeStart: 30,
      })),
      targetSessionId: sessionId,
    }

    await noteBergaComposioEvent(
      soon,
      event('google-calendar.event_starting_soon', { event_id: 'link' }),
      t0,
    )
    const link = async () =>
      (await bergaBrief(scope, { language, now: at(1) })).items.find((i) => i.kind === 'meeting')
        ?.sessionId

    expect(await link()).toBe(sessionId)
    const changes: Partial<AgentConversation>[] = [
      { external: 'slack' },
      { kind: 'channel' },
      { archivedAt: t0 },
      { teamId: otherTeam },
    ]

    for (const change of changes) {
      await agentConversations().updateOne({ sessionId }, { $set: change })
      expect(await link()).toBeUndefined()
      await agentConversations().updateOne(
        { sessionId },
        { $unset: Object.fromEntries(Object.keys(change).map((k) => [k, ''])) },
      )
      await agentConversations().updateOne({ sessionId }, { $set: { teamId: team } })
    }
    expect(await link()).toBe(sessionId)
  })

  test('a cancellation wins over a reminder arriving at the same time', async () => {
    const scope = { teamId: team, userId: new ObjectId().toHexString() }

    await updateBergaBrief(
      scope,
      { preferences: { calendar: true } },
      { language, now: t0, deps: noGit },
    )
    const soon = await triggerFor(scope.userId, 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 30,
    })
    const canceled = await triggerFor(scope.userId, 'google-calendar.event_canceled')

    for (let round = 0; round < 15; round++) {
      const ids = { event_id: `race-${String(round)}` }
      const reminder = () =>
        noteBergaComposioEvent(soon, event('google-calendar.event_starting_soon', ids), t0)
      const cancel = () =>
        noteBergaComposioEvent(canceled, event('google-calendar.event_canceled', ids), t0)

      await Promise.all(round % 2 ? [reminder(), cancel()] : [cancel(), reminder()])
      // A late redelivery of the reminder changes nothing either.
      await reminder()
      expect(
        (await briefSignals().findOne({ ...scope, key: `cal:${account}:${ids.event_id}` }))?.kind,
      ).toBe('meeting_canceled')
    }
    expect(
      (await bergaBrief(scope, { language, now: at(1), deps: noGit })).items.filter(
        (i) => i.kind === 'meeting',
      ),
    ).toEqual([])
  })

  test('cards from before a revocation or a reconnection never reappear', async () => {
    const scope = { teamId: team, userId: new ObjectId().toHexString() }
    const mail = async () =>
      (await bergaBrief(scope, { language, now: at(5), deps: noGit })).items.filter(
        (i) => i.kind === 'mail',
      )

    await updateBergaBrief(
      scope,
      { preferences: { email: true } },
      { language, now: t0, deps: noGit },
    )
    const inbox = await triggerFor(scope.userId, 'gmail.new_message', {}, 'Caixa')

    // An event racing the revocation: whichever lands first, nothing survives it.
    await Promise.all([
      noteBergaComposioEvent(inbox, event('gmail.new_message', { message_id: 'r1' }), t0),
      updateBergaBrief(
        scope,
        { preferences: { email: false } },
        { language, now: t0, deps: noGit },
      ),
    ])
    // Simulate the worst order: the in-flight write lands after the cleanup.
    // It may have landed that way already: the same card either way.
    const late = { ...scope, key: `mail:${String(inbox._id)}:r0:2099-12-11` }

    await briefSignals().replaceOne(
      late,
      {
        ...late,
        source: 'email',
        kind: 'mail',
        consentRevision: 0,
        triggerId: String(inbox._id),
        connectedAccountId: account,
        credentialId: inbox.composio!.credentialId,
        configRevision: 0,
        messageIds: ['r1'],
        count: 1,
        receivedAt: t0,
        updatedAt: t0,
        expiresAt: at(60 * 24),
      },
      { upsert: true },
    )
    await updateBergaBrief(
      scope,
      { preferences: { email: true } },
      { language, now: at(1), deps: noGit },
    )
    expect(await mail()).toEqual([])
    // The next message starts a fresh count instead of adding to the revoked one.
    await noteBergaComposioEvent(inbox, event('gmail.new_message', { message_id: 'r2' }), at(2))
    expect((await mail()).map((item) => item.title)).toEqual(['1 e-mail novo em “Caixa”'])

    // Reconnected through another credential: the old card stays gone.
    const credentialId = await credentialFor(scope.userId, team)

    await agentTriggers().updateOne(
      { _id: inbox._id },
      { $set: { 'composio.credentialId': credentialId } },
    )
    expect(await mail()).toEqual([])
  })
})
