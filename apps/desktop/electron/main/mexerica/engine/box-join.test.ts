import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import { test } from 'node:test'

import { boxWorkerJoin, imageOnlyUpdates } from './box-join.ts'

test('an isolated worker neither advertises nor forwards individual agent updates', async () => {
  const calls: unknown[] = []
  const [status, handle] = imageOnlyUpdates.wrap(
    () => ({ cliVersion: 'fixture', agentUpdate: { updating: 'codex' } }),
    (request) => {
      calls.push(request)

      return Promise.resolve('ok')
    },
  )

  assert.deepEqual(status(), { cliVersion: 'fixture' })
  await assert.rejects(handle({ method: 'agentUpdate', provider: 'codex' }))
  assert.deepEqual(calls, [])
  assert.equal(await handle({ method: 'list' }), 'ok')
  assert.deepEqual(calls, [{ method: 'list' }])
})

test('a worker accepts a single bounded join line and no host credential', async () => {
  const join = `nbj_${randomBytes(32).toString('base64url')}`
  const read = (...parts: string[]) =>
    boxWorkerJoin(Readable.from(parts.map((part) => Buffer.from(part))))

  assert.ok((await read(join.slice(0, 9), join.slice(9), '\n')) === join)
  for (const invalid of ['', `${join}\n${join}`, join.replace('nbj_', 'mxe_'), 'x'.repeat(513)])
    await assert.rejects(read(invalid))
})
