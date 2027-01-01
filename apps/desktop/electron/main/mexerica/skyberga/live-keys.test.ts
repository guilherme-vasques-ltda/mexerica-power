// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { isLiveShortcut, LIVE_BLOCKED, LIVE_KEYS, shortcutOf } from './live-keys.ts'
import { readWorkSteps } from './work-step.ts'
import { isQuickShortcut, QUICK_SHORTCUTS } from './quick-input.ts'
import { DRAFT_SHORTCUTS } from './work-step.ts'

const swift = readFileSync(
  new URL('../../../../local-runtime/skyberga-executor.swift', import.meta.url),
  'utf8',
)

function swiftBlock(start: string) {
  const at = swift.indexOf(start)

  return at < 0 ? '' : swift.slice(at, swift.indexOf('\n    ]', at))
}

test('Live accepts the keys to write and send, including Enter, copy, paste, close and quit', () => {
  for (const keys of [
    'return',
    'enter',
    'cmd+a',
    'cmd+v',
    'cmd+c',
    'cmd+x',
    'delete',
    'backspace',
    'forwarddelete',
    'tab',
    'shift+tab',
    'cmd+w',
    'cmd+q',
    'cmd+return',
    'cmd+shift+z',
    'opt+left',
    'home',
    'end',
    'f1',
    'f12',
    'ctrl+opt+shift+cmd+k',
  ])
    assert.equal(isLiveShortcut(keys), true, keys)
  for (const keys of QUICK_SHORTCUTS) assert.equal(isLiveShortcut(keys), true, keys)
})

test('Live refuses lock screen, log out, force quit and malformed combos', () => {
  for (const keys of [
    'ctrl+cmd+q',
    'cmd+ctrl+q',
    'cmd+shift+q',
    'shift+cmd+q',
    'cmd+opt+shift+q',
    'opt+shift+cmd+q',
    'cmd+opt+escape',
    'opt+cmd+escape',
    'cmd+cmd+q',
    'cmd+',
    '+q',
    '',
    'hyper+q',
    'fn+q',
    'cmd+f13',
    'cmd+Q',
    'power',
    'ctrl+opt+cmd+eject',
    'a+b',
    'cmd+shift+opt+ctrl+cmd+q',
  ])
    assert.equal(isLiveShortcut(keys), false, keys)
  assert.equal(isLiveShortcut(undefined), false)
})

test('the Quick list stays closed while Live is broad', () => {
  for (const keys of ['return', 'cmd+a', 'cmd+v', 'cmd+c', 'delete', 'tab', 'cmd+w', 'cmd+q'])
    assert.equal(isQuickShortcut(keys), false, keys)
})

test('the Swift executor allows exactly the same Live keys and blocked combos as main', () => {
  const keyNames = (block: string) =>
    [...block.matchAll(/"([^"\n]+)": [(\d]/g)].map((match) => match[1]).sort()

  assert.deepEqual(
    [
      ...keyNames(swiftBlock('static let characters: [String: CGKeyCode] = [')),
      ...keyNames(
        swiftBlock('static let named: [String: (code: CGKeyCode, flags: CGEventFlags)] = ['),
      ),
    ].sort(),
    [...LIVE_KEYS].sort(),
  )
  const blocked = [
    ...swiftBlock('static let blocked: [Set<String>] = [').matchAll(/\[((?:"[^"]+",? ?)+)\]/g),
  ].map((match) => [...match[1].matchAll(/"([^"]+)"/g)].map((part) => part[1]).sort())

  assert.deepEqual(blocked.sort(), LIVE_BLOCKED.map((combo) => [...combo].sort()).sort())
})

test('the executor and the step agree on which shortcuts can check a draft', () => {
  const block = swiftBlock('static let draftShortcuts: Set<String> = [')
  const keys = [...block.matchAll(/"([^"\n]+)"/g)].map((match) => match[1])

  assert.deepEqual(keys.sort(), [...DRAFT_SHORTCUTS].sort())
  assert.ok(keys.every(isLiveShortcut))
})

test('the other names of a key are the same key, for every rule too', () => {
  for (const [said, keys] of [
    ['option+right', 'opt+right'],
    ['cmd+alt+f', 'cmd+opt+f'],
    ['Command+N', 'cmd+n'],
    ['Control+ArrowLeft', 'ctrl+left'],
    ['Esc', 'escape'],
    ['a', 'a'],
  ])
    assert.equal(shortcutOf(said), keys)
  for (const said of ['option+command+esc', 'control+command+q', 'alt+opt+f', 'A', 'hyper+a', ''])
    assert.equal(shortcutOf(said), null, said)
  const ends = (keys: string) => readWorkSteps([{ action: 'keys', keys }])![0]!.ends

  assert.equal(ends('Command+Return'), 'send')
  assert.equal(ends('command+delete'), 'delete')
})
