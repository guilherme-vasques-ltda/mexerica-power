import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { before, mock } from 'node:test'

import type * as WindowSession from './window-session.ts'
import type { BrowserWindow } from 'electron'

const userData = mkdtempSync(join(tmpdir(), 'window-session-'))
let session: typeof WindowSession

before(async () => {
  mock.module('electron', {
    namedExports: {
      app: { getPath: () => userData },
      BrowserWindow: {},
      ipcMain: {},
      screen: {},
    },
  })
  mock.module('../auth/config.ts', { namedExports: { readConfig: async () => null } })
  mock.module('../auth-session.ts', { namedExports: { authSession: {} } })
  session = await import('./window-session.ts')
})

class FakeWindow extends EventEmitter {
  webContents = new EventEmitter()
  readonly x: number
  constructor(x: number) {
    super()
    this.x = x
    session.trackWindow(this as unknown as BrowserWindow, null)
  }
  isDestroyed = () => false
  isMaximized = () => false
  isFullScreen = () => false
  getNormalBounds = () => ({ x: this.x, y: 0, width: 900, height: 700 })
}

const reopened = () =>
  (
    JSON.parse(readFileSync(join(userData, 'window-session.json'), 'utf8')) as {
      windows: { bounds: { x: number } }[]
    }
  ).windows
    .map(({ bounds }) => bounds.x)
    .toSorted((a, b) => a - b)

test('a window that refuses to close takes back the quit and stays one to reopen', () => {
  const [recording] = [new FakeWindow(1), new FakeWindow(2)]

  // Quit: the windows close, and the page refuses.
  session.markAppQuitting()
  recording.emit('close')
  recording.webContents.emit('will-prevent-unload')
  assert.equal(session.isAppQuitting(), false)

  // Its close button, with another window open: refused again.
  recording.emit('close')
  recording.webContents.emit('will-prevent-unload')
  session.markAppQuitting()
  assert.deepEqual(reopened(), [1, 2])
})
