import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('the app sets the network settings of its pages before it is ready', () => {
  const main = readFileSync(new URL('../../main.ts', import.meta.url), 'utf8')
  const at = main.indexOf(
    "\napp.commandLine.appendSwitch('blink-settings', 'dnsPrefetchingEnabled=false')",
  )

  assert.ok(at > 0 && at < main.indexOf('\n  .whenReady()'))
})
