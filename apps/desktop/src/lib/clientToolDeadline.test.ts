// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { withClientToolDeadline } from './clientToolDeadline.ts'

const never = () => new Promise<never>(() => {})

test('an invoke that never settles rejects instead of parking the turn forever', async () => {
  const seen: { toolName: string; deadlineMs: number }[] = []

  await assert.rejects(
    withClientToolDeadline('local_exec', never, {
      deadlineMs: 10,
      onDeadline: (i) => seen.push(i),
    }),
    /Command did not respond after 0s on this computer\./,
  )
  assert.deepEqual(seen, [{ toolName: 'local_exec', deadlineMs: 10 }])
})

test('a result that arrives in time passes through untouched', async () => {
  const out = { stdout: 'hi', stderr: '', exitCode: 0 }

  assert.equal(
    await withClientToolDeadline('local_exec', async () => out, { deadlineMs: 5_000 }),
    out,
  )
})

test('a rejection from the tool itself is not masked by the deadline', async () => {
  await assert.rejects(
    withClientToolDeadline(
      'local_exec',
      async () => {
        throw new Error('no handler')
      },
      {
        deadlineMs: 5_000,
      },
    ),
    /no handler/,
  )
})

test('the deadline timer is cleared once the call settles', async () => {
  let fired = false

  await withClientToolDeadline('local_exec', async () => 'done', {
    deadlineMs: 10,
    onDeadline: () => {
      fired = true
    },
  })
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(fired, false)
})
