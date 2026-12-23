import assert from 'node:assert/strict'
import { test } from 'node:test'

import { approvalMarks } from '../outside-signals/approval-marks.ts'

const automation = {
  triggerId: 't1',
  kind: 'save_folder',
  target: '/Users/ana/Reports',
  basis: 'b',
}

test('a card offers to allow for good only what it can name', () => {
  assert.deepEqual(approvalMarks({ automation: { ...automation, extra: 1 } }), { automation })
  for (const bad of [
    undefined,
    null,
    'x',
    { ...automation, kind: 'run_command' },
    { ...automation, target: '' },
    { ...automation, triggerId: 1 },
    { ...automation, basis: undefined },
  ])
    assert.deepEqual(approvalMarks({ automation: bad }), {})
  assert.deepEqual(approvalMarks(undefined), {})
})
