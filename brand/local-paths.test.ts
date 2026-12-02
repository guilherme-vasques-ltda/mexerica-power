import assert from 'node:assert/strict'
import { test } from 'node:test'

import { configRoot } from './local-paths.ts'

test('config uses the UNIX home by default, not an old product profile', () => {
  assert.equal(configRoot('darwin', {}, '/profile'), '/profile/.config/mexerica')
  assert.equal(configRoot('linux', {}, '/profile'), '/profile/.config/mexerica')
})

test('config follows XDG only when it is absolute', () => {
  assert.equal(configRoot('linux', { XDG_CONFIG_HOME: '/config' }, '/profile'), '/config/mexerica')
  assert.equal(
    configRoot('linux', { XDG_CONFIG_HOME: 'relative' }, '/profile'),
    '/profile/.config/mexerica',
  )
})

test('Windows uses APPDATA without HOME and falls back to the OS profile', () => {
  assert.equal(
    configRoot('win32', { APPDATA: 'D:\\Roaming', XDG_CONFIG_HOME: '/ignored' }, 'C:\\Profile'),
    'D:\\Roaming\\Mexerica\\config',
  )
  assert.equal(
    configRoot('win32', {}, 'C:\\Profile'),
    'C:\\Profile\\AppData\\Roaming\\Mexerica\\config',
  )
})

test('Windows falls back for paths without a drive or UNC share', () => {
  for (const APPDATA of ['\\Roaming', 'D:Roaming']) {
    assert.equal(
      configRoot('win32', { APPDATA }, 'C:\\Profile'),
      'C:\\Profile\\AppData\\Roaming\\Mexerica\\config',
    )
  }
  assert.equal(
    configRoot('win32', { APPDATA: '\\\\server\\share\\Roaming' }, 'C:\\Profile'),
    '\\\\server\\share\\Roaming\\Mexerica\\config',
  )
})
