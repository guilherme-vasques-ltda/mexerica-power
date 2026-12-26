// A fire a reads check let through is never parked in the shared queue: it cannot be taken by another
// consumer (a channel, the app's next turn, another turn of the Task), put back after a failure, or
// published outside the conversation it was checked for. Hermetic: the local queue, no Redis.
import { describe, expect, test } from 'bun:test'

import { buildPendingUserMessage, drainPendingUserMessages } from '@/lib/agent/pending-messages'
import { enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import { requeuePendingAtHead } from '@/lib/agent/pending-queue'
import { systemSender } from '@/lib/agent/message-metadata'

import { claimReadsDelivery } from './delivery'

const user = 'user-queue-test'
const sessionOf = (name: string) => `${name}-${crypto.randomUUID()}`
const fire = (id: string, gated: boolean) => ({
  ...buildPendingUserMessage({
    renderedText: 'fire',
    metadata: systemSender('trigger:x', 'X', '/t'),
    source: 'agent.resource',
    actorUserId: user,
  }),
  id,
  ...(gated ? { gateConsent: 'owner:1' } : {}),
})

describe('the shared queue and a fire a reads check let through', () => {
  test('it is refused when parked, and an ordinary fire still is', async () => {
    const session = sessionOf('parked')

    expect(await enqueuePendingUserMessage(user, session, fire('a', true))).toBe(false)
    expect(await enqueuePendingUserMessage(user, session, fire('b', false))).toBe(true)
    expect((await drainPendingUserMessages(user, session, user)).map((m) => m.id)).toEqual(['b'])
  })

  test('it is not put back after a failed turn, and the others are', async () => {
    const session = sessionOf('back')

    await requeuePendingAtHead(user, session, [fire('a', true), fire('b', false)])
    expect((await drainPendingUserMessages(user, session, user)).map((m) => m.id)).toEqual(['b'])
  })
})

describe('the claim of a delivery', () => {
  const triggerId = '65f0000000000000000000bb'
  const own = (extra: Record<string, unknown> = {}) => ({
    ...buildPendingUserMessage({
      renderedText: 'fire',
      metadata: systemSender(`trigger:${triggerId}`, 'X', '/t'),
      source: 'agent.resource',
      actorUserId: user,
    }),
    id: 'fire',
    scheduledTriggerId: triggerId,
    gateConsent: 'owner:1',
    ...extra,
  })
  const task = { sessionId: 's' }
  const claim = () => {
    const calls = { claimed: 0, released: 0 }

    return {
      calls,
      claim: () => {
        calls.claimed += 1

        return Promise.resolve(() => {
          calls.released += 1
        })
      },
    }
  }
  const yes = () => Promise.resolve(true)

  test('after a revocation nothing is claimed, so nothing starts or publishes', async () => {
    const c = claim()
    const result = await claimReadsDelivery(own(), triggerId, task, 's', c.claim, () =>
      Promise.resolve(false),
    )

    expect(result).toEqual({ reason: 'check_not_standing' })
    expect(c.calls.claimed).toBe(0)
  })

  test('with no Trigger named, or none of its fire, nothing is claimed either', async () => {
    const c = claim()

    expect(await claimReadsDelivery(own(), undefined, task, 's', c.claim, yes)).toEqual({
      reason: 'check_not_standing',
    })
    expect(
      await claimReadsDelivery(own({ gateConsent: undefined }), triggerId, task, 's', c.claim, yes),
    ).toEqual({ reason: 'check_not_standing' })
    expect(c.calls.claimed).toBe(0)
  })

  test('the owner the delivery was made for is the one asked about', async () => {
    const asked: (string | undefined)[] = []

    await claimReadsDelivery(own(), triggerId, task, 's', claim().claim, (_t, _s, _c, owner) => {
      asked.push(owner)

      return Promise.resolve(true)
    })
    expect(asked).toEqual([user])
  })

  test('a busy conversation drops it instead of parking it', async () => {
    expect(
      await claimReadsDelivery(own(), triggerId, task, 's', () => Promise.resolve(null), yes),
    ).toEqual({ reason: 'target_busy' })
  })

  test('revocation during a denied claim is not counted as busy', async () => {
    let valid = true
    const deny = async () => {
      valid = false

      return null
    }

    expect(await claimReadsDelivery(own(), triggerId, task, 's', deny, async () => valid)).toEqual({
      reason: 'check_not_standing',
    })
  })

  test('a check that stands gets the claim and releases it', async () => {
    const c = claim()
    const result = await claimReadsDelivery(own(), triggerId, task, 's', c.claim, yes)

    expect(c.calls.claimed).toBe(1)
    if ('release' in result) result.release()
    expect(c.calls.released).toBe(1)
  })
})
