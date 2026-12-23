import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  isNewer,
  parseBotPackage,
  parseInstalledBots,
  parsePackagesOffer,
  providerName,
  withPackageCommands,
} from './contract.ts'

test('packages are offered only where the server announces this version of them', () => {
  assert.equal(parsePackagesOffer({ botPackages: { version: 1, limits: {} } }), true)
  for (const answer of [undefined, null, {}, { botPackages: {} }, { botPackages: { version: 2 } }])
    assert.equal(parsePackagesOffer(answer), false)
})

test('a newer server may add fields and states without breaking this app', () => {
  const read = parseBotPackage({
    packageId: 'humanana',
    version: '1.2.0',
    revision: 3,
    later: true,
    requirements: [{ provider: 'gmail', required: true, reason: 'Mail', state: 'paused' }],
    commands: [{ key: 'review', description: 'Reviews' }],
    memories: [{ id: 'a', text: 'Note', edited: false }],
  })

  assert.equal(read.requirements[0]?.state, 'unknown')
  assert.deepEqual(read.commands[0]?.needs, [])
  assert.deepEqual(read.memories, [{ id: 'a', text: 'Note' }])
  assert.throws(() => parseBotPackage({}))
  assert.deepEqual(parseInstalledBots({ bots: [{ botId: 'b' }, null] }), [])
})

test('versions compare by number', () => {
  assert.equal(isNewer('1.10.0', '1.9.0'), true)
  assert.equal(isNewer('1.0.0', '1.0.0'), false)
  assert.equal(isNewer('1.0.0', '2.0.0'), false)
})

test('a package command replaces an agent command with its name, and changes nothing without one', () => {
  const own = [{ name: 'review' }, { name: 'compact' }]

  assert.deepEqual(withPackageCommands(own, []), own)
  assert.deepEqual(
    withPackageCommands(own, [{ key: 'review', description: 'Reviews', needs: [] }]),
    [{ name: 'review', description: 'Reviews' }, { name: 'compact' }],
  )
})

test('a service has a readable name', () => {
  assert.equal(providerName('googledrive'), 'Google Drive')
  assert.equal(providerName('notion'), 'Notion')
})
