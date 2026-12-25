import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { MutationObserver, onlineManager, QueryObserver } from '@tanstack/react-query'

import { isUnansweredChange } from '../../api/errors.ts'

import { createQueryClient, retryRead } from './client.ts'

const refusal = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'Refused', code })}`)

test('a read that got no answer is tried once more, then given up', () => {
  const offline = new Error("Error invoking remote method 'atlas:x': Error: fetch failed")

  assert.equal(retryRead(0, offline), true)
  assert.equal(retryRead(1, offline), false)
})

test('a refusal the backend wrote is not asked again', () => {
  assert.equal(retryRead(0, refusal('not_found')), false)
  assert.equal(retryRead(0, refusal('forbidden')), false)
  assert.equal(retryRead(0, refusal('internal_error')), false)
})

test('a rejected session, a switched account or a timeout is not retried', () => {
  assert.equal(retryRead(0, refusal('unauthorized')), false)
  assert.equal(retryRead(0, new Error('AccountChangedError: switched')), false)
  assert.equal(retryRead(0, new Error('This operation was aborted due to timeout')), false)
  assert.equal(retryRead(0, new Error('Connect Timeout Error (timeout: 10000ms)')), false)
})

test('a write is never retried and a hidden window does not poll', () => {
  const defaults = createQueryClient().getDefaultOptions()

  assert.equal(defaults.mutations?.retry, false)
  assert.equal(defaults.queries?.refetchIntervalInBackground, false)
})

const offline = new Error(
  "Error invoking remote method 'x': Error: Backend request failed: POST /x",
)

test('without a connection a change fails at once, and is not sent when it returns', async (t) => {
  t.after(() => onlineManager.setOnline(true))
  const client = createQueryClient()
  let sent = 0
  const change = new MutationObserver(client, {
    mutationFn: () => {
      sent += 1

      return Promise.reject(offline)
    },
  })

  client.mount()
  t.after(() => client.unmount())
  onlineManager.setOnline(false)
  await assert.rejects(change.mutate(), offline)
  assert.equal(change.getCurrentResult().isPending, false)
  assert.equal(isUnansweredChange(offline), true)
  onlineManager.setOnline(true)
  await wait(20)
  assert.equal(sent, 1)
})

test('a server on this computer takes a change with the Wi-Fi off', async (t) => {
  t.after(() => onlineManager.setOnline(true))
  onlineManager.setOnline(false)
  const change = new MutationObserver(createQueryClient(), { mutationFn: async () => 'saved' })

  assert.equal(await change.mutate(), 'saved')
})

test('a read still waits for the connection and goes on by itself', async (t) => {
  t.after(() => onlineManager.setOnline(true))
  const client = createQueryClient()
  let reads = 0
  const read = new QueryObserver(client, {
    queryKey: ['list'],
    queryFn: () => {
      reads += 1

      return reads
    },
  })

  client.mount()
  t.after(() => client.unmount())
  onlineManager.setOnline(false)
  t.after(read.subscribe(() => {}))
  await wait(20)
  assert.equal(read.getCurrentResult().fetchStatus, 'paused')
  assert.equal(reads, 0)
  onlineManager.setOnline(true)
  await wait(20)
  assert.equal(read.getCurrentResult().data, 1)
  assert.equal(isUnansweredChange(new Error('fetch failed')), false)
})
