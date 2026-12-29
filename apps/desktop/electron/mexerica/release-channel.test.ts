// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { before, mock, test } from 'node:test'

import { desktopUpdates } from './desktop-update-channel.ts'

import type * as UpdaterModule from '../main/updater.ts'

// The switches as they ship, on the default backend: the case the inherited
// updater tests cannot reach, since they set the switches themselves.
const updaterCalls: string[] = []
const feeds: unknown[] = []
let updater: typeof UpdaterModule

before(async () => {
  mock.module('electron', {
    namedExports: {
      app: { getVersion: () => '0.1.0', getPath: () => '/nonexistent' },
      autoUpdater: new EventEmitter(),
      BrowserWindow: { getAllWindows: () => [] },
    },
  })
  mock.module('electron-updater', {
    defaultExport: {
      autoUpdater: Object.assign(new EventEmitter(), {
        checkForUpdates: () => {
          updaterCalls.push('check')

          return Promise.resolve(null)
        },
        downloadUpdate: () => {
          updaterCalls.push('download')

          return Promise.resolve([])
        },
        quitAndInstall: () => {
          updaterCalls.push('quit')
        },
        setFeedURL: (options: unknown) => {
          feeds.push(options)
        },
      }),
    },
  })
  mock.module('../api-endpoint.ts', {
    namedExports: {
      isNuphosCloud: () => true,
      apiUrl: () => 'https://api.mexerica.app',
      DEFAULT_API_URL: 'https://api.mexerica.app',
    },
  })
  mock.module('../analytics.ts', {
    namedExports: { captureMain: mock.fn(), captureMainException: mock.fn() },
  })
  mock.module('../main/window-session.ts', { namedExports: { markAppQuitting: mock.fn() } })
  mock.module('../main/auto-update-electron.ts', {
    namedExports: { startAutoInstall: mock.fn(), stopAutoInstall: mock.fn() },
  })
  updater = await import('../main/updater.ts')
})

test('this build checks the download site for an update on the default backend', async () => {
  await updater.initAutoUpdaterEvents()
  updater.checkForUpdates()
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(updaterCalls, ['check'])
  assert.equal(feeds.length, 1)
  assert.deepEqual(
    { ...(feeds[0] as object), updateProvider: undefined },
    {
      provider: 'custom',
      updateProvider: undefined,
      url: desktopUpdates.url,
    },
  )
  assert.equal(updater.getUpdaterState().kind, 'up-to-date')
  assert.equal(updater.readyUpdate(), null)
})
