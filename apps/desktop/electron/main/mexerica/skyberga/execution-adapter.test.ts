// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { frameChanged, FRAME_GRID } from './capture-adapter.ts'
import { prepareNativeExecution, verifyNativeAction } from './execution-adapter.ts'

test('an executor that does not say how it acted wrote nothing, and any other odd answer is unknown', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'executor-'))
  const executable = join(folder, 'executor')

  t.after(() => rmSync(folder, { recursive: true }))
  for (const [answer, expected] of [
    ['{"verified":false}', 'not_dispatched'],
    ['{"verified":true}', 'unknown'],
    ['{}', 'unknown'],
    ['{"verified":false,"via":"magic"}', 'unknown'],
    ['not json', 'unknown'],
  ] as const) {
    writeFileSync(
      executable,
      "#!/bin/sh\necho 'ready 1'\nread request\necho '" + answer + "'\nread end\n",
    )
    chmodSync(executable, 0o700)
    const job = await prepareNativeExecution(
      executable,
      {
        pid: 2,
        startTime: '1:1',
        windowId: 3,
        mode: 'act',
        action: 'click',
        role: 'AXButton',
        bounds: { x: 0, y: 0, width: 10, height: 10 },
        button: 'left',
      },
      performance.now() + 900,
      new AbortController().signal,
    )

    assert.ok(job)
    assert.equal(await job.send(), expected, answer)
    job.discard()
  }
})

test('B2 an independent color change cannot verify an unconfirmed AX press', () => {
  const size = FRAME_GRID.width * FRAME_GRID.height * 4
  const before = Buffer.alloc(size, 15)
  const after = Buffer.alloc(size, 180)

  assert.equal(frameChanged(before, after), true)
  const receipt = {
    verification: 'unknown',
    evidence: { via: 'ax-press', verified: false, observedSummary: 'unconfirmed' },
  } as const

  assert.deepEqual(verifyNativeAction('click', receipt), receipt)
  assert.deepEqual(
    verifyNativeAction('click', {
      verification: 'verified',
      evidence: { via: 'ax-press', verified: true, observedSummary: 'content_changed' },
    }),
    receipt,
  )
})
