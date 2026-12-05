import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { before, mock, test } from 'node:test'

import type * as ChangelogModule from '../main/changelog.ts'
import type * as UpdaterModule from '../main/updater.ts'

// The switches as they ship, on the default backend: the case the inherited
// updater and changelog tests cannot reach, since they set the switches themselves.
const updaterCalls: string[] = []
let requests = 0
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
      }),
    },
  })
  mock.module('../api-endpoint.ts', { namedExports: { isNuphosCloud: () => true } })
  mock.module('../analytics.ts', {
    namedExports: { captureMain: mock.fn(), captureMainException: mock.fn() },
  })
  mock.module('../main/window-session.ts', { namedExports: { markAppQuitting: mock.fn() } })
  mock.module('../main/auto-update-electron.ts', {
    namedExports: { startAutoInstall: mock.fn() },
  })
  mock.method(globalThis, 'fetch', () => {
    requests++

    return Promise.resolve(Response.json({ version: 1, entries: [] }))
  })
  updater = await import('../main/updater.ts')
  changelog = await import('../main/changelog.ts')
})

test('this build checks the download site for an update on the default backend', async () => {
  updater.initAutoUpdaterEvents()
  updater.checkForUpdates()
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(updaterCalls, ['check'])
  assert.equal(updater.getUpdaterState().kind, 'up-to-date')
  assert.equal(updater.readyUpdate(), null)
})

test('the update feed is the Mexerica download site over HTTPS', () => {
  const { build } = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  ) as { build: { publish: { provider: string; url: string } } }

  assert.deepEqual(build.publish, {
    provider: 'generic',
    url: 'https://download.mexerica.app/desktop/stable',
  })
})

test('this build never requests a changelog feed', async () => {
  await changelog.fetchChangelogOnce()
  assert.equal(requests, 0)
  assert.deepEqual(changelog.getChangelogState(), { kind: 'unavailable' })
})
