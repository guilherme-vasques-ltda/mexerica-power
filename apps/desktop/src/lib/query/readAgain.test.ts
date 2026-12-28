import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { QueryObserver } from '@tanstack/react-query'

import { createQueryClient } from './client.ts'
import { readAgain } from './readAgain.ts'

const settle = () => new Promise((resolve) => setImmediate(resolve))
const queryKey = ['chat']

/** A query on screen that holds 'first' and whose every later read waits to be answered. */
async function onScreen() {
  const client = createQueryClient()
  const reads: ReturnType<typeof Promise.withResolvers<string>>[] = []
  const queryFn = () => {
    const read = Promise.withResolvers<string>()

    reads.push(read)

    return read.promise
  }
  const shown = new QueryObserver(client, { queryKey, queryFn, retry: false })
  const leave = shown.subscribe(() => {})

  reads[0].resolve('first')
  await settle()
  reads.splice(0)

  return { client, reads, leave, data: () => client.getQueryData(queryKey) }
}

test('a burst joins the read under way, which shows, and reads once more after it', async () => {
  const { client, reads, leave, data } = await onScreen()
  let landed = 0
  let done: unknown

  void readAgain(client, { queryKey })
  for (let change = 0; change < 4; change++)
    void readAgain(client, { queryKey }, () => landed++).then(() => {
      done = data()
    })
  assert.equal(reads.length, 1, 'no change cancels the read or starts another')
  reads[0].resolve('second')
  await settle()
  assert.equal(data(), 'second', 'the joined read is shown')
  assert.equal(reads.length, 2)
  assert.equal(landed, 1, 'told between the two reads')
  assert.equal(done, undefined, 'not over until the second')
  reads[1].resolve('last')
  await settle()
  assert.equal(done, 'last')
  assert.equal(reads.length, 2, 'nothing left to read')
  leave()
  client.clear()
})

test('a joined read that fails is followed by the one more', async () => {
  const { client, reads, leave, data } = await onScreen()

  void readAgain(client, { queryKey })
  void readAgain(client, { queryKey })
  reads[0].reject(new Error('502'))
  await settle()
  reads[1].resolve('last')
  await settle()
  assert.equal(data(), 'last')
  leave()
  client.clear()
})

test('what changed while a read left behind was under way is read on coming back', async () => {
  const { client, reads, leave, data } = await onScreen()

  void readAgain(client, { queryKey })
  leave()
  void readAgain(client, { queryKey })
  reads[0].resolve('second')
  await settle()
  assert.equal(data(), 'second')
  assert.equal(reads.length, 1, 'nothing is read while it is off screen')
  assert.equal(client.getQueryState(queryKey)?.isInvalidated, true, 'it knows it is behind')
  client.clear()
})

test('a read that hangs is replaced, waiting twice as long each time', async (context) => {
  context.after(() => mock.timers.reset())
  const { client, reads, leave, data } = await onScreen()

  mock.timers.enable({ apis: ['setTimeout'] })
  void readAgain(client, { queryKey })
  void readAgain(client, { queryKey })
  mock.timers.tick(9_999)
  assert.equal(reads.length, 1)
  mock.timers.tick(1)
  assert.equal(reads.length, 2, 'the hung read no longer holds the chat')
  mock.timers.tick(19_999)
  assert.equal(reads.length, 2, 'a slow link gets longer to finish')
  mock.timers.tick(1)
  assert.equal(reads.length, 3)
  reads[2].resolve('second')
  await settle()
  reads[3].resolve('last')
  reads[0].resolve('stale')
  await settle()
  assert.equal(data(), 'last', 'the hung read landing late changes nothing')
  mock.timers.tick(1_000_000)
  assert.equal(reads.length, 4, 'landing ends the wait')
  leave()
  client.clear()
})
