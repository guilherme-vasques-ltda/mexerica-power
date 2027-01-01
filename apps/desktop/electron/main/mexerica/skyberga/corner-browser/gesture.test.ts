import assert from 'node:assert/strict'
import test from 'node:test'
import { cornerGesture } from './gesture.ts'

type Gesture = Parameters<typeof cornerGesture>[0]
type Target = NonNullable<Awaited<ReturnType<Gesture['read']>>>

const target = { token: 'button-1', origin: 'https://example.org', name: 'Send', effect: 'send' }

function scenario(value = target as Target) {
  const owner = new AbortController()
  const events: string[] = []
  const options: Gesture = {
    owned: () => true,
    read: async () => ({ ...value }),
    signal: owner.signal,
    askedToPay: false,
    confirm: async ({ effect }) => {
      events.push(effect)

      return true
    },
    activate: async (_target, current) => {
      assert.equal(current(), true)
      events.push('click')

      return true
    },
  }

  return { options, owner, events }
}

test('send and delete each need a yes; unknown effects stay manual', async () => {
  for (const effect of ['send', 'delete', 'unknown'] as const) {
    const { options, events } = scenario({ ...target, effect })

    assert.equal(await cornerGesture(options), effect === 'unknown' ? 'manual' : 'observed')
    assert.deepEqual(events, effect === 'unknown' ? [] : [effect, 'click'])
  }
  const { options, events } = scenario()

  assert.equal(await cornerGesture({ ...options, confirm: async () => false }), 'cancelled')
  assert.deepEqual(events, [])
})

test('a pay effect never trusts the planner to grant permission', async () => {
  const { options, events } = scenario({ ...target, effect: 'pay', name: 'Pay' })

  assert.equal(await cornerGesture(options), 'manual')
  assert.deepEqual(events, [])
  assert.equal(await cornerGesture({ ...options, askedToPay: true }), 'observed')
  assert.deepEqual(events, ['pay', 'click'])
})

test('approval never applies to a replacement control, effect or origin', async () => {
  for (const changed of [
    { token: 'button-2' },
    { name: 'Pay' },
    { effect: 'pay' as const },
    { origin: 'https://example.net' },
  ]) {
    const { options, events } = scenario()
    let first = true

    options.read = async () => {
      const result = first ? (target as Target) : ({ ...target, ...changed } as Target)

      first = false

      return result
    }
    assert.equal(await cornerGesture(options), 'cancelled')
    assert.deepEqual(events, ['send'])
  }
})

test('revocation during approval prevents any click and an uncertain write is not repeated', async () => {
  const { options, owner, events } = scenario()

  assert.equal(
    await cornerGesture({
      ...options,
      confirm: async () => {
        owner.abort()

        return true
      },
    }),
    'cancelled',
  )
  assert.deepEqual(events, [])
  const once = scenario()

  assert.equal(
    await cornerGesture({
      ...once.options,
      activate: async () => {
        once.events.push('click')
        throw new Error('Unverified')
      },
    }),
    'unverified',
  )
  assert.deepEqual(once.events, ['send', 'click'])
})
