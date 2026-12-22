import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { getShortcutGroups } from '../../lib/shortcutsCatalog.ts'

import { tipText, WAITING_TIPS } from './tips.ts'

import type { WaitingTip } from './tips.ts'

const SRC = join(import.meta.dirname, '../..')

function sourceOf(path: string): string {
  try {
    return readFileSync(join(SRC, path), 'utf8')
  } catch {
    return ''
  }
}

/** The controls a tip names that the file said to draw them no longer does. */
const missingControls = (tips: readonly WaitingTip[]) =>
  tips.flatMap((tip) =>
    tip.controls
      .filter((control) => !sourceOf(control.drawnIn).includes(`t('${control.name()}')`))
      .map((control) => `${tip.id}: "${control.name()}" is not in ${control.drawnIn}`),
  )

test('every control a tip names is still drawn', () => {
  assert.deepEqual(missingControls(WAITING_TIPS), [])
})

test('a tip naming a button that no longer exists is reported', () => {
  const gone = (drawnIn: string): WaitingTip => ({
    id: 'snooze',
    controls: [{ name: () => 'Button that was removed', drawnIn }],
    text: () => '',
  })

  assert.equal(missingControls([gone('views/inbox/SnoozeMenu.tsx')]).length, 1)
  assert.equal(missingControls([gone('views/inbox/FileThatWasRemoved.tsx')]).length, 1)
})

test('every shortcut a tip teaches is on the shortcuts sheet under that name', () => {
  const sheet = getShortcutGroups('enter').flatMap((group) => group.entries)

  for (const { id, shortcut } of WAITING_TIPS) {
    if (!shortcut) continue
    const listed = sheet.filter((entry) => entry.label.includes(shortcut.listedAs()))

    assert.ok(
      listed.some((entry) => entry.combos.includes(shortcut.combo)),
      `${id}: ${shortcut.combo} is not listed`,
    )
  }
})

test('there are at most ten tips, each once and with no placeholder left', () => {
  assert.ok(WAITING_TIPS.length <= 10)
  assert.equal(new Set(WAITING_TIPS.map((tip) => tip.id)).size, WAITING_TIPS.length)
  for (const tip of WAITING_TIPS) assert.doesNotMatch(tipText(tip), /[{}!]/, tip.id)
})
