import assert from 'node:assert/strict'
import { test } from 'node:test'

import { linuxEngineIssue, serverSupportsEngine, supportedLibc } from './platform.ts'

test('a Mac-only server never enables a new profile on another desktop', () => {
  const prior = { mexericaEngine: 1 }
  const all = { ...prior, mexericaEnginePlatforms: ['darwin', 'linux', 'win32'] }

  for (const platform of ['darwin', 'linux', 'win32'] as const) {
    assert.equal(serverSupportsEngine(null, platform), false)
    assert.equal(serverSupportsEngine({}, platform, true), false)
    assert.equal(serverSupportsEngine(prior, platform), platform === 'darwin')
    assert.equal(serverSupportsEngine(prior, platform, true), true)
    assert.equal(serverSupportsEngine(all, platform), true)
    assert.equal(serverSupportsEngine({ ...all, mexericaEngine: 2 }, platform), false)
    for (const mexericaEnginePlatforms of [null, [], 'linux', ['android']])
      assert.equal(serverSupportsEngine({ ...prior, mexericaEnginePlatforms }, platform), false)
  }
})

test('Linux requires the supported glibc runtime, including on an empty profile', () => {
  for (const version of [undefined, 'musl', '2.9', '2.35', '2.36-beta', '1.99'])
    assert.equal(supportedLibc(version), false)
  for (const version of ['2.36', '2.36.1', '2.40', '3.0'])
    assert.equal(supportedLibc(version), true)
})

test(
  'a missing or invalid Linux runtime report blocks only the engine',
  { skip: process.platform !== 'linux' },
  (t) => {
    const mock = t.mock.method(process.report, 'getReport', () => ({}))

    assert.equal(linuxEngineIssue(), 'unsupported-linux')
    mock.mock.mockImplementation(() => {
      throw new Error('No report')
    })
    assert.equal(linuxEngineIssue(), 'unsupported-linux')
    mock.mock.mockImplementation(() => ({ header: { glibcVersionRuntime: '2.36' } }))
    assert.equal(linuxEngineIssue(), undefined)
  },
)
