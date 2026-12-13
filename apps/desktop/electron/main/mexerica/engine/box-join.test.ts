import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import { test } from 'node:test'

import { boxWorkerJoin } from './box-join.ts'

test('a worker accepts a single bounded join line and no host credential', async () => {
  const join = `nbj_${randomBytes(32).toString('base64url')}`
  const read = (...parts: string[]) =>
    boxWorkerJoin(Readable.from(parts.map((part) => Buffer.from(part))))

  assert.ok((await read(join.slice(0, 9), join.slice(9), '\n')) === join)
  for (const invalid of ['', `${join}\n${join}`, join.replace('nbj_', 'mxe_'), 'x'.repeat(513)])
    await assert.rejects(read(invalid))
})
