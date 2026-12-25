import assert from 'node:assert/strict'
import test from 'node:test'

import { isMac } from '../../lib/platform.ts'

import { effortStepCombos } from './effortStep.ts'
import { visibleShortcutGroups } from './visibleShortcutGroups.ts'

const groups = [
  {
    title: 'Chat',
    entries: [
      { label: 'Select effort', combos: ['ctrl+shift+m'] },
      { label: 'Lower effort', combos: [effortStepCombos(isMac)[0]] },
      { label: 'Raise effort', combos: [effortStepCombos(isMac)[1]] },
      { label: 'Stop response', combos: ['esc'] },
    ],
  },
]

test('the effort rows disappear when the effort shortcuts are off', () => {
  assert.deepEqual(
    visibleShortcutGroups(groups, false)[0].entries.map((entry) => entry.label),
    ['Select effort', 'Stop response'],
  )
  assert.equal(groups[0].entries.length, 4)
})

test('every row stays when effort shortcuts are on', () => {
  assert.deepEqual(
    visibleShortcutGroups(groups, true)[0].entries.map((entry) => entry.label),
    ['Select effort', 'Lower effort', 'Raise effort', 'Stop response'],
  )
})
