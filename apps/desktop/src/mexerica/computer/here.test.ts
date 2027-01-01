import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasComputer, offeredHere } from './here.ts'

const page = globalThis as { mexericaNoComputer?: boolean }

test('the Desktop offers everything', () => {
  assert.equal(hasComputer(), true)
  for (const key of ['team.terminal', 'device.localExec', 'aws.clusters'])
    assert.equal(offeredHere(key), true)
})

test('without a computer, only what runs elsewhere is offered', () => {
  page.mexericaNoComputer = true
  try {
    for (const key of [
      'team.browser',
      'team.deviceApps',
      'team.terminal',
      'device.connectAi',
      'device.localExec',
      'device.deviceApps',
      'device.skyberga',
      'preferences.localSetup',
      'aws.clusters',
    ])
      assert.equal(offeredHere(key), false, key)
    for (const key of ['team.files', 'workspace.computers', 'device.appearance'])
      assert.equal(offeredHere(key), true, key)
  } finally {
    delete page.mexericaNoComputer
  }
})
