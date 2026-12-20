// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createCitationItem } from '../citations/citationModel.ts'

import { parseUnifiedDiff } from './diffModel.ts'
import {
  applyLineClick,
  buildDiffExcerpt,
  diffCitationCovers,
  findDiffCitation,
  lineTargetForRow,
  selectionContains,
  selectionFromRange,
} from './diffSelection.ts'

import type { DiffRowEntry, DiffSelectionState } from './diffSelection.ts'

const patch = '@@ -1,2 +1,2 @@\n const a = 1\n-const b = 2\n+const b = 3'
const rows = parseUnifiedDiff(patch)
const stacked: DiffRowEntry[] = rows.map((row) => ({ row, cellSide: 'unified' }))

test('lineTargetForRow picks the line number and side per layout', () => {
  const context = rows[1]
  const removed = rows[2]
  const added = rows[3]

  assert.deepEqual(lineTargetForRow(context, 'unified'), { side: 'new', line: 1 })
  assert.deepEqual(lineTargetForRow(removed, 'unified'), { side: 'old', line: 2 })
  assert.deepEqual(lineTargetForRow(added, 'unified'), { side: 'new', line: 2 })
  assert.deepEqual(lineTargetForRow(context, 'left'), { side: 'old', line: 1 })
  assert.deepEqual(lineTargetForRow(context, 'right'), { side: 'new', line: 1 })
  assert.deepEqual(lineTargetForRow(removed, 'left'), { side: 'old', line: 2 })
  assert.deepEqual(lineTargetForRow(added, 'right'), { side: 'new', line: 2 })
})

test('non-line rows are not selectable', () => {
  const hunk = rows[0]

  assert.equal(lineTargetForRow(hunk, 'unified'), null)
  assert.equal(lineTargetForRow({ ...hunk, kind: 'noNewline' }, 'unified'), null)
})

test('applyLineClick selects, extends on the same side and restarts across sides', () => {
  const first = applyLineClick(null, { side: 'new', line: 1 }, false)

  assert.deepEqual(first, { side: 'new', anchor: 1, focus: 1 })

  const extended = applyLineClick(first, { side: 'new', line: 3 }, true)

  assert.deepEqual(extended, { side: 'new', anchor: 1, focus: 3 })
  assert.equal(selectionContains(extended, { side: 'new', line: 2 }), true)
  assert.equal(selectionContains(extended, { side: 'old', line: 2 }), false)

  const crossed = applyLineClick(extended, { side: 'old', line: 2 }, true)

  assert.deepEqual(crossed, { side: 'old', anchor: 2, focus: 2 })
  assert.equal(selectionContains(crossed, { side: 'new', line: 2 }), false)
})

test('buildDiffExcerpt joins marked lines inside the selected range only', () => {
  const selection: DiffSelectionState = { side: 'new', anchor: 1, focus: 2 }

  assert.equal(buildDiffExcerpt(stacked, selection), ' const a = 1\n+const b = 3')

  const oldSelection = selectionFromRange('old', 2, 2)

  assert.equal(buildDiffExcerpt(stacked, oldSelection), '−const b = 2')
})

test('diff citations cover matching file, side and line range', () => {
  const citation = createCitationItem(
    {
      source: { kind: 'diff', filePath: 'src/app.ts', startLine: 2, endLine: 4, side: 'new' },
      excerpt: '+const b = 3',
      comment: 'note',
    },
    'id-1',
  )

  assert.ok(citation)
  assert.equal(diffCitationCovers(citation, 'src/app.ts', { side: 'new', line: 2 }), true)
  assert.equal(diffCitationCovers(citation, 'src/app.ts', { side: 'new', line: 4 }), true)
  assert.equal(diffCitationCovers(citation, 'src/app.ts', { side: 'new', line: 5 }), false)
  assert.equal(diffCitationCovers(citation, 'src/app.ts', { side: 'old', line: 2 }), false)
  assert.equal(diffCitationCovers(citation, 'src/other.ts', { side: 'new', line: 2 }), false)
  assert.equal(findDiffCitation([citation], 'src/app.ts', { side: 'new', line: 3 })?.id, 'id-1')
  assert.equal(findDiffCitation([citation], 'src/app.ts', { side: 'old', line: 3 }), undefined)
})
