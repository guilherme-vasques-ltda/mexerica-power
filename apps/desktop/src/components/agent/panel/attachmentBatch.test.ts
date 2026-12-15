import assert from 'node:assert/strict'
import test from 'node:test'

function reference(groupId: string, expiresAt: number) {
  return {
    groupId,
    expiresAt: new Date(expiresAt).toISOString(),
    files: [{ fileName: 'fixture.txt', size: 5, status: 'ready' }],
  }
}

async function implementation() {
  const loaded = await import('./attachmentBatch.ts').catch(() => null)

  assert.ok(loaded, 'the attachment batch does not exist yet')

  return loaded
}

test('retries a cancelled file without uploading a confirmed sibling again', async () => {
  const { attachmentBatch } = await implementation()
  const sent: string[] = []
  const ready = reference('first', 10_000)
  const final = reference('second', 10_000)
  const batch = attachmentBatch(['first', 'second'], {
    upload: async (path, signal, progress) => {
      sent.push(path)
      if (path === 'second' && sent.length === 2) {
        progress(50)
        await new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => resolve(), { once: true }),
        )
        signal.throwIfAborted()
      }
      progress(100)

      return path === 'first' ? ready : final
    },
    now: () => 100,
    changed: () => {},
  })
  const completed = batch.start()

  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(
    batch.files().map((file) => file.status),
    ['done', 'uploading'],
  )
  batch.cancel(1)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(
    batch.files().map((file) => file.status),
    ['done', 'cancelled'],
  )
  batch.retry(1)
  assert.deepEqual(await completed, [ready, final])
  assert.deepEqual(sent, ['first', 'second', 'second'])
})

test('expired references are not sent when the remaining file completes', async () => {
  const { attachmentBatch } = await implementation()
  let now = 0
  let second = false
  const batch = attachmentBatch(['first', 'second'], {
    upload: async (path) => {
      if (path === 'first') return reference('first', now + 500)
      if (!second) {
        second = true
        throw new Error('simulated failure')
      }

      return reference('second', now + 1000)
    },
    now: () => now,
    changed: () => {},
  })
  const completed = batch.start()

  await new Promise((resolve) => setImmediate(resolve))
  now = 600
  batch.retry(1)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(
    batch.files().map((file) => file.status),
    ['failed', 'done'],
  )
  batch.retry(0)
  assert.equal((await completed).length, 2)
})
