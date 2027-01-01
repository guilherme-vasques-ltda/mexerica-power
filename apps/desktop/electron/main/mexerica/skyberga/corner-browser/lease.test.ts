import assert from 'node:assert/strict'
import test from 'node:test'
import { createCornerLease } from './lease.ts'

test('pause, navigation, manual control and a changed account invalidate work immediately', async () => {
  const owner = new AbortController()
  const lease = createCornerLease(owner.signal)
  const steps = [lease.changePage, lease.pause, lease.take, () => owner.abort()]

  for (const interrupt of steps) {
    const grant = lease.grant()!

    assert.equal(grant.current(), true)
    interrupt()
    assert.equal(grant.signal.aborted, true)
    assert.equal(grant.current(), false)
    if (lease.mode() === 'paused' || lease.mode() === 'manual') {
      assert.equal(lease.grant(), null)
      assert.equal(await lease.resume(async () => true), true)
      assert.equal(grant.current(), false)
    }
  }
  assert.equal(lease.mode(), 'stopped')
  assert.equal(lease.grant(), null)
})

test('manual control is not returned on a blocked or stale probe', async () => {
  const owner = new AbortController()
  const lease = createCornerLease(owner.signal)

  lease.take()
  assert.equal(await lease.resume(async () => false), false)
  assert.equal(lease.mode(), 'manual')
  let allow!: (value: boolean) => void
  const probe = new Promise<boolean>((resolve) => {
    allow = resolve
  })
  const resume = lease.resume(() => probe)

  lease.changePage()
  allow(true)
  assert.equal(await resume, false)
  assert.equal(lease.grant(), null)
  lease.stop()
  assert.equal(lease.mode(), 'stopped')
})
