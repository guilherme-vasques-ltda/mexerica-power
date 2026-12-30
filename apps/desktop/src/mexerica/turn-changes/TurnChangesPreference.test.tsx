// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'

import { renderUi } from '../project-workspaces/ui-test-fixtures.tsx'

import { TURN_CHANGES_ENABLED_KEY, setTurnChangesEnabled } from './preference.ts'
import { TurnChangesPreference } from './TurnChangesPreference.tsx'

beforeEach(() => {
  setTurnChangesEnabled(true)
  if (typeof localStorage !== 'undefined') localStorage.clear()
})

test('the Appearance switch starts on and saves the local preference', async () => {
  await renderUi(<TurnChangesPreference />, async ({ body, click }) => {
    const phrase = 'Shows what the Agent changed in each job.'
    const control = body.querySelector('[role="switch"]')

    assert.equal(body.querySelector('legend')?.textContent, 'Projects')
    assert.ok(body.textContent?.includes(phrase))
    assert.equal(control?.getAttribute('aria-label'), phrase)
    assert.equal(control?.getAttribute('aria-checked'), 'true')
    await click(phrase)
    assert.equal(control?.getAttribute('aria-checked'), 'false')
    assert.equal(localStorage.getItem(TURN_CHANGES_ENABLED_KEY), 'off')
    await click(phrase)
    assert.equal(control?.getAttribute('aria-checked'), 'true')
    assert.equal(localStorage.getItem(TURN_CHANGES_ENABLED_KEY), 'on')
  })
})
