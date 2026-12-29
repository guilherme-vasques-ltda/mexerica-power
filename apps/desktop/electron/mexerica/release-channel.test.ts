// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { before, mock, test } from 'node:test'

import { desktopUpdates } from './desktop-update-channel.ts'

import type * as ChangelogModule from '../main/changelog.ts'
import type * as UpdaterModule from '../main/updater.ts'

// The switches as they ship, on the default backend: the case the inherited
// updater and changelog tests cannot reach, since they set the switches themselves.
const updaterCalls: string[] = []
const feeds: unknown[] = []
const changelogRequests: string[] = []
let updater: typeof UpdaterModule
let changelog: typeof ChangelogModule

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
  mock.method(globalThis, 'fetch', (url: string) => {
    changelogRequests.push(url)

    return Promise.resolve(Response.json({ version: 1, entries: [] }))
  })
  updater = await import('../main/updater.ts')
  changelog = await import('../main/changelog.ts')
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

test('this build reads What is new from the product site', async () => {
  await changelog.fetchChangelogOnce()
  assert.deepEqual(changelogRequests, ['https://www.mexerica.app/changelog/feed.json'])
  assert.deepEqual(changelog.getChangelogState(), { kind: 'unavailable' })
})
