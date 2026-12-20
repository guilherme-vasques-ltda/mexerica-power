import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type * as Sources from './sources.ts'

let sources: typeof Sources

before(async () => {
  mock.module('electron', {
    namedExports: {
      BrowserWindow: { getAllWindows: () => [] },
      desktopCapturer: { getSources: async () => [] },
    },
  })
  sources = await import('./sources.ts')
})

test('eligibleSources drops our own windows, empty names and protected apps', () => {
  const filtered = sources.eligibleSources(
    [
      { id: 'window:1:0', name: 'Mexerica' },
      { id: 'window:2:0', name: '   ' },
      { id: 'window:3:0', name: 'PayPal Checkout' },
      { id: 'window:4:0', name: 'Nubank' },
      { id: 'window:5:0', name: '1Password' },
      { id: 'window:6:0', name: 'Bitwarden' },
      { id: 'window:7:0', name: 'Banco do Brasil' },
      { id: 'window:8:0', name: 'Notes' },
      { id: 'window:9:0', name: 'Visual Studio Code' },
    ],
    { ownSourceIds: ['window:1:0'] },
  )

  assert.deepEqual(
    filtered.map((source) => source.name),
    ['Notes', 'Visual Studio Code'],
  )
})

test('eligibleSources respects a custom protected names list', () => {
  const filtered = sources.eligibleSources(
    [
      { id: 'a', name: 'Secret App' },
      { id: 'b', name: 'Other' },
    ],
    { ownSourceIds: [], protectedNames: ['secret app'] },
  )

  assert.deepEqual(
    filtered.map((source) => source.id),
    ['b'],
  )
})

test('eligibleSources drops windows of apps the person protected', () => {
  const filtered = sources.eligibleSources(
    [
      { id: 'window:1:0', name: 'Diário' },
      { id: 'window:2:0', name: 'Notes' },
    ],
    { ownSourceIds: [], protectedNames: [...sources.PROTECTED_WINDOW_NAMES, 'Diário'] },
  )

  assert.deepEqual(
    filtered.map((source) => source.id),
    ['window:2:0'],
  )
})

test('isProtectedWindowName matches a protected name inside a longer word', () => {
  assert.equal(sources.isProtectedWindowName('KeePassXC'), true)
  assert.equal(sources.isProtectedWindowName('Notes'), false)
})
