import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { boxPaywall, boxPaywallLimitRead } from '../views/settings/boxPaywallStore.ts'

import { createBoxRental } from './box-rental.ts'

const refusal = new Error(
  '__ATLAS_API_ERROR__{"code":"box_vcpu_limit","message":"Choose a computer plan"}',
)

afterEach(() => boxPaywall.close())

test('the replacement form cannot create while the same window owns the original rental', async () => {
  const rental = createBoxRental('team')
  const requests: string[] = []
  const created: string[] = []
  const result = Promise.withResolvers<{ deviceId: string }>()
  const mountForm = (name: string) => () =>
    rental.submit(
      () => {
        requests.push(name)
        if (requests.length === 1) return Promise.reject(refusal)

        return result.promise
      },
      (id) => created.push(id),
      assert.fail,
      true,
    )

  rental.open()
  rental.setAvailable(true)
  await mountForm('original')()
  const checkout = boxPaywall.current()

  assert.ok(checkout)
  boxPaywallLimitRead(0)
  rental.setAvailable(false)
  await mountForm('hidden')()
  assert.equal(boxPaywall.current(), checkout)
  boxPaywallLimitRead(4)
  assert.equal(rental.phase(), 'checkout')
  assert.deepEqual(requests, ['original'])
  rental.setAvailable(true)
  await mountForm('replacement')()
  assert.equal(rental.phase(), 'creating')
  assert.deepEqual(requests, ['original', 'original'])

  result.resolve({ deviceId: 'original-box' })
  await result.promise
  assert.equal(rental.phase(), 'idle')
  assert.deepEqual(created, ['original-box'])
})

test('closing the originating window cancels automatic rental without undoing the purchase', async () => {
  for (const paidBeforeClose of [true, false]) {
    const rental = createBoxRental('team')
    const requests: string[] = []
    const submit = (name: string) =>
      rental.submit(
        async () => {
          requests.push(name)
          if (requests.length === 1) throw refusal

          return { deviceId: name }
        },
        () => {},
        assert.fail,
        true,
      )

    rental.open()
    rental.setAvailable(true)
    await submit('original')
    const checkout = boxPaywall.current()

    assert.ok(checkout)
    boxPaywallLimitRead(0)
    rental.setAvailable(false)
    if (paidBeforeClose) boxPaywallLimitRead(4)
    rental.close()
    assert.equal(boxPaywall.current(), null)
    rental.open()
    checkout.retry()
    boxPaywallLimitRead(4)
    rental.setAvailable(true)
    assert.deepEqual(requests, ['original'])
    assert.equal(rental.phase(), 'idle')
    await submit('explicit')
    assert.deepEqual(requests, ['original', 'explicit'])
  }
})
