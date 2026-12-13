import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

const window = new Window()

Object.assign(globalThis, { window, CustomEvent: window.CustomEvent })

const { requestSettingsSection } = await import('./openSettings.ts')

test('a request names the section for the active pane to open', () => {
  const seen: unknown[] = []

  window.addEventListener('mexerica:open-settings', (event) =>
    seen.push((event as unknown as CustomEvent).detail),
  )
  requestSettingsSection('account.vault')
  assert.deepEqual(seen, ['account.vault'])
})
