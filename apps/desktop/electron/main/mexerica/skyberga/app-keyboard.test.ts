import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

test('any window of Mexerica with the keyboard counts, not only the bar', async () => {
  const bar = { isFocused: () => false }
  const corner = { isFocused: () => false }
  const windows = [bar, corner]

  mock.module('electron', {
    namedExports: {
      BrowserWindow: {
        getFocusedWindow: () => windows.find((win) => win.isFocused()) ?? null,
      },
    },
  })
  const { appHasKeyboard } = await import('./app-keyboard.ts')

  assert.equal(appHasKeyboard(), false)
  corner.isFocused = () => true
  assert.equal(appHasKeyboard(), true, 'the browser of the corner, with the bar out of it')
  corner.isFocused = () => false
  bar.isFocused = () => true
  assert.equal(appHasKeyboard(), true)
})
