// A shortcut registered with the system is taken from every other app, so none of the app's may be
// one that takes screenshots: the system's own, or the default of a widely used screenshot tool.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { DEFAULT_GLOBAL_DICTATION_SHORTCUT } from '../../../../../packages/personal-areas/src/global-dictation.ts'
import { DEFAULT_SHOW_ON_SCREEN_SHORTCUT } from '../../../shared/mexerica/show-on-screen.ts'

import { preferences } from './skyberga/preferences.ts'

type Platform = 'darwin' | 'win32' | 'linux'

const PLATFORMS: readonly Platform[] = ['darwin', 'win32', 'linux']

function takesScreenshot(shortcut: string, platform: Platform): boolean {
  const parts = shortcut.toLowerCase().split('+')
  const key = parts.pop() ?? ''
  const mac = platform === 'darwin'
  const names: Record<string, string> = {
    commandorcontrol: mac ? 'meta' : 'ctrl',
    cmdorctrl: mac ? 'meta' : 'ctrl',
    command: 'meta',
    cmd: 'meta',
    super: 'meta',
    meta: 'meta',
    mod: mac ? 'meta' : 'ctrl',
    control: 'ctrl',
    ctrl: 'ctrl',
    alt: 'alt',
    option: 'alt',
    shift: 'shift',
  }
  const held = new Set(parts.map((part) => names[part] ?? part))

  if (key === 'printscreen') return true
  if (!held.has('shift')) return false
  const primary = held.has('meta') || held.has('ctrl')

  // macOS itself (3 to 6), and the defaults of other screenshot tools on the other digits.
  if (primary && /^\d$/.test(key)) return true
  if (primary && !held.has('alt') && key === 'c') return true

  // Windows snipping and screen recording.
  return !mac && held.has('meta') && (key === 's' || key === 'r')
}

const skyberga = preferences(path.join(os.tmpdir(), 'no-saved-settings')).load('nobody')

/** Every file that registers a system shortcut, with the one it ships with. */
const REGISTERED: Record<string, string> = {
  'main/mexerica/global-dictation-bridge.ts': DEFAULT_GLOBAL_DICTATION_SHORTCUT,
  'main/mexerica/show-on-screen/bridge.ts': DEFAULT_SHOW_ON_SCREEN_SHORTCUT,
  'main/mexerica/skyberga/bootstrap.ts': skyberga.shortcuts.focusHud,
}

const desktop = fileURLToPath(new URL('../../../', import.meta.url))

const sources = ['electron', 'shared'].flatMap((root) =>
  readdirSync(path.join(desktop, root), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .map((file) => ({
      file: `${root}/${file.replaceAll(path.sep, '/')}`,
      text: readFileSync(path.join(desktop, root, file), 'utf8'),
    })),
)

test('the screenshot shortcuts of each system are recognized', () => {
  for (const digit of ['2', '3', '4', '5'])
    assert.equal(takesScreenshot(`CommandOrControl+Shift+${digit}`, 'darwin'), true, digit)
  assert.equal(takesScreenshot('Command+Control+Shift+4', 'darwin'), true)
  assert.equal(takesScreenshot('PrintScreen', 'win32'), true)
  assert.equal(takesScreenshot('Alt+PrintScreen', 'linux'), true)
  assert.equal(takesScreenshot('Super+Shift+S', 'win32'), true)
  assert.equal(takesScreenshot('CommandOrControl+Shift+2', 'win32'), true)
  assert.equal(takesScreenshot('CommandOrControl+Alt+Shift+S', 'darwin'), false)
})

test('a new system shortcut has to be listed here', () => {
  const files = sources
    .filter(({ text }) => /globalShortcut\s*\.\s*register(All)?\(/.test(text))
    .map(({ file }) => file.replace(/^electron\//, ''))

  assert.deepEqual(files.sort(), Object.keys(REGISTERED).sort())
})

test('no system shortcut the app ships takes a screenshot key', () => {
  for (const [file, shortcut] of Object.entries(REGISTERED))
    for (const platform of PLATFORMS)
      assert.equal(
        takesScreenshot(shortcut, platform),
        false,
        `${file} on ${platform}: ${shortcut}`,
      )
})

const MODIFIERS =
  /^(CommandOrControl|CmdOrCtrl|Command|Cmd|Control|Ctrl|Alt|Option|Shift|Super|Meta)$/

/** A quoted string that reads as an accelerator: modifiers and a key, or Print Screen alone. */
function isAccelerator(value: string): boolean {
  const parts = value.split('+')
  const key = parts.pop() ?? ''

  if (!parts.every((part) => MODIFIERS.test(part))) return false

  return key === 'PrintScreen' || (parts.length > 0 && /^[A-Za-z0-9]+$/.test(key))
}

test('no accelerator written in the main process takes a screenshot key', () => {
  for (const { file, text } of sources)
    for (const [, shortcut = ''] of text.matchAll(/['"`]([A-Za-z0-9+]+)['"`]/g))
      if (isAccelerator(shortcut))
        for (const platform of PLATFORMS)
          assert.equal(takesScreenshot(shortcut, platform), false, `${file}: ${shortcut}`)
})
