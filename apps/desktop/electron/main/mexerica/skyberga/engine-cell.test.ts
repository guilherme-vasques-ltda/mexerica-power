// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cellCall } from './engine-cell.ts'
import { engineAction } from './x11-driver.ts'

const intent = (label: string, text: string, role = 'AXTextField') =>
  ({
    action: 'type_text',
    args: { text },
    target: { semantic: { role, redactedLabel: label } },
  }) as never
const where = { session: 's', pid: 1, window_id: 2, element_token: 's1:3' }
const calc = 'org.libreoffice.script'

test('only a cell of the spreadsheet is written by the engine, with nothing it does not know', () => {
  assert.deepEqual(cellCall(intent('B3', '187'), calc, { ...where, text: '187', literal: true }), {
    tool: 'set_value',
    args: { ...where, value: '187' },
  })
  assert.equal(cellCall(intent('B3', '187'), 'com.apple.Safari', where), null)
  assert.equal(cellCall(intent('Name', '187'), calc, where), null)
  assert.equal(cellCall(intent('B3', '1\n2'), calc, where), null)
})

test('a cell read back by the engine is told as written, and one refused as not tried', async () => {
  for (const [reply, expected] of [
    [{ effect: 'confirmed', evidence: [{ kind: 'value_readback' }] }, 'verified'],
    [{ effect: 'unverifiable', evidence: [] }, 'unknown'],
    [{ effect: 'refused' }, 'not_dispatched'],
  ] as const) {
    const job = engineAction(
      {
        child: {} as never,
        run: async (_call, _signal, _ask, allowed) => {
          assert.equal(allowed?.(), true)

          return { content: [], structuredContent: reply } as never
        },
      },
      { tool: 'set_value', args: { ...where, value: '187' } },
      new AbortController().signal,
      performance.now() + 1000,
    )
    const result = (await job!.write(() => true)) as string | { verification: string }

    assert.equal(typeof result === 'string' ? result : result.verification, expected)
  }
})
