// Mexerica (MEP-1241): who skips the card before each app, and the switch both app versions send.
import { expect, test } from 'bun:test'

import { publishAtOnce } from '@/lib/agent/devices/local-runtime/presence'
import { localRuntimeStatusSchema } from '@/lib/agent/devices/local-runtime/protocol'

import { ownBotSkipsAppCard } from './app-cards'

const free = { avoidBrowsers: false, askEachApp: false, phoneResume: true }
const strict = { avoidBrowsers: true, askEachApp: true, phoneResume: false }
const owner = { userId: 'owner', turnOrigin: 'user' as const, turnHuman: true }

function store(computerPreferences?: unknown) {
  return {
    get: () =>
      Promise.resolve({
        conn: 'c',
        seenAt: 1,
        status: localRuntimeStatusSchema.parse({ agents: {}, computerPreferences }),
      } as never),
  }
}

test("the owner's own Bot, with them watching, skips it where the computer has the switch off", async () => {
  expect(await ownBotSkipsAppCard(owner, 'owner', 'mac', store(free))).toBe(true)
  expect(
    await ownBotSkipsAppCard(
      { ...owner, conversationOwnerUserId: 'owner' },
      'owner',
      'mac',
      store(free),
    ),
  ).toBe(true)
  expect(await ownBotSkipsAppCard(owner, 'owner', 'mac', store(strict))).toBe(false)
})

test("a guest, another person's Bot and an automatic turn never inherit the freer mode", async () => {
  // A guest driving the owner's computer.
  expect(await ownBotSkipsAppCard({ ...owner, userId: 'guest' }, 'owner', 'mac', store(free))).toBe(
    false,
  )
  // The owner in another person's conversation, whose Bot it is.
  expect(
    await ownBotSkipsAppCard(
      { ...owner, conversationOwnerUserId: 'other' },
      'owner',
      'mac',
      store(free),
    ),
  ).toBe(false)
  // Nobody watching: a trigger, an automation, a delegation.
  expect(
    await ownBotSkipsAppCard({ ...owner, turnOrigin: 'trigger' }, 'owner', 'mac', store(free)),
  ).toBe(false)
  expect(
    await ownBotSkipsAppCard({ ...owner, turnHuman: undefined }, 'owner', 'mac', store(free)),
  ).toBe(false)
})

test('a computer that never sent the switch, or cannot be read, keeps asking', async () => {
  expect(await ownBotSkipsAppCard(owner, 'owner', 'mac', store())).toBe(false)
  expect(await ownBotSkipsAppCard(owner, 'owner', 'mac', store({ askEachApp: false }))).toBe(false)
  expect(
    await ownBotSkipsAppCard(owner, 'owner', 'mac', {
      get: () => Promise.reject(new Error('down')),
    }),
  ).toBe(false)
  expect(
    await ownBotSkipsAppCard(owner, 'owner', 'mac', { get: () => Promise.resolve(null) }),
  ).toBe(false)
})

test('the status carries the switches, an older app without them parses, and a change is sent at once', () => {
  const now = localRuntimeStatusSchema.parse({ agents: {}, computerPreferences: free })
  const before = localRuntimeStatusSchema.parse({ agents: {} })

  expect(now.computerPreferences).toEqual(free)
  expect(before.computerPreferences).toBeUndefined()
  expect(
    localRuntimeStatusSchema.parse({ agents: {}, computerPreferences: { askEachApp: 'no' } })
      .computerPreferences,
  ).toBeUndefined()
  expect(
    publishAtOnce(now, localRuntimeStatusSchema.parse({ agents: {}, computerPreferences: strict })),
  ).toBe(true)
  expect(publishAtOnce(now, before)).toBe(true)
})
