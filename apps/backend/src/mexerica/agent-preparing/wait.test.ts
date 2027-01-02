import { expect, test } from 'bun:test'

import { localRuntimeStatusSchema } from '@/lib/agent/devices/local-runtime/protocol'

import { awaitPreparedAgent } from './wait'

const local = { userId: '0123456789abcdef01234567', deviceId: 'device-1' }
const endpoint = { runtimeId: `local_${local.userId}_${local.deviceId}_hermes`, local }

/** A computer that reports each of `reports` in turn, then keeps reporting the last one. */
function computer(...reports: ('running' | 'failed' | undefined)[]) {
  let reads = 0
  let waits = 0
  const getPresence = async () => {
    const preparation = reports[Math.min(reads++, reports.length - 1)]
    const status = localRuntimeStatusSchema.parse({
      agents: { hermes: { cli: { installed: true, loggedIn: true, preparation } } },
    })

    return { status } as never
  }
  const wait = (signal = new AbortController().signal) =>
    awaitPreparedAgent(
      endpoint,
      { signal, locale: 'pt-BR', onWaiting: () => waits++ },
      { getPresence, pollMs: 1 },
    )

  return { wait, reads: () => reads, waits: () => waits }
}

test('a ready agent is not waited for', async () => {
  const ready = computer(undefined)

  await ready.wait()
  expect([ready.reads(), ready.waits()]).toEqual([1, 0])
})

test('the turn waits for a preparing agent, and says so once', async () => {
  const preparing = computer('running', 'running', 'running', undefined)

  await preparing.wait()
  expect([preparing.reads(), preparing.waits()]).toEqual([4, 1])
})

test('a failed preparation ends the turn saying what to do, in the turn’s language', async () => {
  const error = await computer('running', 'failed')
    .wait()
    .then(
      () => undefined,
      (thrown: unknown) => thrown as { code: string; message: string },
    )

  expect(error?.code).toBe('runtime_preparation_failed')
  expect(error?.message).toContain('Confira a internet')
})

test('a stopped turn stops waiting', async () => {
  const stop = new AbortController()

  stop.abort()
  await computer('running').wait(stop.signal)
})
