import { describe, expect, test } from 'bun:test'

import { memoryBergaDrive } from '../test-doubles'

import { bergaDriveOfCall } from './berga-drive-call'

import type { BergaDrive } from './berga-drive'
import type { CallTicket } from './limits'

const START = new Date('2026-12-18T12:00:00Z')
const on = { berga: true, bergaActs: true, bergaActsFor: ['team-1:person-1'] }
const ticket = (over: Partial<CallTicket> = {}): CallTicket => ({
  id: 'call-1',
  userId: 'person-1',
  sessionId: 'berga-chat',
  teamId: 'team-1',
  provider: 'openai',
  model: 'm',
  voice: 'v',
  language: 'pt-BR',
  silenceSeconds: 60,
  ...over,
})
const given = (over: Partial<BergaDrive> = {}): BergaDrive => ({
  version: 1,
  teamId: 'team-1',
  bots: ['bot-1'],
  actions: ['task'],
  grantedAt: START,
  expiresAt: new Date(START.getTime() + 30 * 60_000),
  ...over,
})

function setup(drive: BergaDrive | null = given()) {
  const store = memoryBergaDrive()
  let now = START

  if (drive) store.kept.set('person-1', drive)
  const asked: string[] = []
  const deps = {
    store,
    isBerga: (sessionId: string) => {
      asked.push(sessionId)

      return Promise.resolve(sessionId === 'berga-chat')
    },
    now: () => now,
  }

  return {
    store,
    deps,
    asked,
    at: (minutes: number) => {
      now = new Date(START.getTime() + minutes * 60_000)
    },
  }
}

describe('the permission given before the drive, in one call', () => {
  test('a call to the Berga takes it as it opens, and it ends with the call', async () => {
    const { store, deps } = setup()
    const drive = bergaDriveOfCall(ticket(), on, deps)

    expect(await drive.take()).toMatchObject({ bots: ['bot-1'], actions: ['task'] })
    expect(store.kept.get('person-1')?.callId).toBe('call-1')
    await drive.end()
    expect(store.kept.has('person-1')).toBe(false)
    // With no list, as it ships, any person's call takes their own.
    const open = setup()

    expect(
      await bergaDriveOfCall(ticket(), { berga: true, bergaActs: true }, open.deps).take(),
    ).toMatchObject({ bots: ['bot-1'] })
  })

  test('a call that cannot use it leaves it free: switch off, another conversation, no team, no word times', async () => {
    for (const [settings, call] of [
      [{ berga: true, bergaActs: false }, ticket()],
      [{ berga: false, bergaActs: true }, ticket()],
      // Narrowed to nobody, or to someone else: not this person in this team.
      [{ berga: true, bergaActs: true, bergaActsFor: [] }, ticket()],
      [{ ...on, bergaActsFor: ['team-1:person-2', 'team-2:person-1'] }, ticket()],
      [on, ticket({ sessionId: 'bot-chat' })],
      [on, ticket({ teamId: undefined })],
      [on, ticket({ provider: 'google' })],
      [on, ticket({ teamId: 'team-2' })],
    ] as const) {
      const { store, deps } = setup()
      const drive = bergaDriveOfCall(call, settings, deps)

      expect(await drive.take()).toBeNull()
      await drive.end()
      expect(store.kept.get('person-1')).toEqual(given())
    }
  })

  test('with the switch off nothing is even read', async () => {
    const { deps, asked } = setup()

    await bergaDriveOfCall(ticket(), { berga: true, bergaActs: false }, deps).take()
    expect(asked).toEqual([])
  })

  test('one given while the call is on is for the next call, never this one', async () => {
    const { store, deps } = setup(null)
    const drive = bergaDriveOfCall(ticket(), on, deps)

    expect(await drive.take()).toBeNull()
    store.kept.set('person-1', given())
    expect(await drive.take()).toBeNull()
    expect(store.kept.get('person-1')?.callId).toBeUndefined()
    // The call that had none ends nothing.
    await drive.end()
    expect(store.kept.get('person-1')).toEqual(given())
    expect(await bergaDriveOfCall(ticket({ id: 'call-2' }), on, deps).take()).not.toBeNull()
  })

  test('of two calls only the first has it, and the second ending takes nothing back', async () => {
    const { store, deps } = setup()
    const first = bergaDriveOfCall(ticket(), on, deps)
    const second = bergaDriveOfCall(ticket({ id: 'call-2' }), on, deps)

    expect(await first.take()).not.toBeNull()
    expect(await second.take()).toBeNull()
    await second.end()
    expect(store.kept.get('person-1')?.callId).toBe('call-1')
  })

  test('a lapsed one is not taken', async () => {
    const { store, deps, at } = setup()

    at(30)
    expect(await bergaDriveOfCall(ticket(), on, deps).take()).toBeNull()
    expect(store.kept.get('person-1')?.callId).toBeUndefined()
  })

  test('taken back, or given again, during the call: the call ending touches nothing of the new one', async () => {
    const { store, deps } = setup()
    const drive = bergaDriveOfCall(ticket(), on, deps)

    await drive.take()
    await store.end('person-1')
    store.kept.set('person-1', given({ actions: ['event'] }))
    await drive.end()
    expect(store.kept.get('person-1')).toEqual(given({ actions: ['event'] }))
  })

  test('a call that ends while it is being taken still gives it back, and one that ended takes nothing', async () => {
    const { store, deps } = setup()
    const drive = bergaDriveOfCall(ticket(), on, deps)
    const taking = drive.take()

    await drive.end()
    expect(await taking).not.toBeNull()
    expect(store.kept.has('person-1')).toBe(false)
    const { store: other, deps: otherDeps } = setup()
    const late = bergaDriveOfCall(ticket(), on, otherDeps)

    await late.end()
    expect(await late.take()).toBeNull()
    expect(other.kept.get('person-1')?.callId).toBeUndefined()
  })

  test('a store that fails is no permission, and never an error for the call', async () => {
    const { deps } = setup()
    const failing = {
      ...deps,
      store: { ...deps.store, take: () => Promise.reject(new Error('down')) },
    }
    const drive = bergaDriveOfCall(ticket(), on, failing)

    expect(await drive.take()).toBeNull()
    await drive.end()
  })
})
