// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { surfaceNow } from './surface-now.ts'

test('one helper answers each question at once, in order, and a silent one is no answer', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'skyberga-now-'))
  const helper = join(folder, 'helper')

  t.after(() => rmSync(folder, { recursive: true }))
  writeFileSync(
    helper,
    `#!/bin/sh\nn=0\nwhile read id pid win; do n=$((n+1)); [ "$pid" = 9 ] && sleep 2; echo "{\\"at\\":$id,\\"surface\\":{\\"n\\":$n,\\"pid\\":\\"$pid\\"}}"; done\n`,
    { mode: 0o700 },
  )
  const now = surfaceNow(helper, [], 1000)

  t.after(now.close)
  assert.deepEqual(now.ask(), { n: 1, pid: '' })
  const began = performance.now()

  for (let n = 2; n < 22; n++)
    assert.deepEqual(now.ask({ appPid: 7, windowId: 3 }), { n, pid: '7' })
  assert.ok(performance.now() - began < 400)
  assert.equal(now.ask({ appPid: 9, windowId: 3 }), null)
  // After one that did not answer, another helper takes the next question.
  assert.deepEqual(now.ask(), { n: 1, pid: '' })
})
