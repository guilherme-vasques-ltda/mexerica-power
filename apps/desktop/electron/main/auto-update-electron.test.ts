import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { before, mock } from 'node:test'

import type * as AutoInstall from './auto-update-electron.ts'

let userData = ''
let loads = 0
let idleSeconds = 3_600
let unsaved = false

before(() => {
  mock.module('electron', {
    namedExports: {
      app: { getPath: () => userData },
      powerMonitor: { getSystemIdleTime: () => idleSeconds },
    },
  })
  mock.module('./local-runtime/sleep-prevention-electron.ts', {
    namedExports: { taskActivity: { refresh: async () => false } },
  })
  mock.module('./mexerica/global-dictation-bridge.ts', {
    namedExports: { meetingUnsaved: () => unsaved },
  })
})

/** The preference as a fresh app launch reads it, with `saved` as this computer's file. */
async function launch(saved?: string) {
  userData = mkdtempSync(join(tmpdir(), 'auto-update-'))
  if (saved !== undefined) writeFileSync(join(userData, 'auto-update.json'), saved)
  loads += 1

  return (await import(`./auto-update-electron.ts?launch=${String(loads)}`)) as typeof AutoInstall
}

test('a computer whose owner never chose installs updates automatically', async () => {
  assert.deepEqual((await launch()).readAutoInstall(), { enabled: true })
})

test('a computer whose owner turned it off stays off', async () => {
  assert.deepEqual((await launch('{"enabled":false}')).readAutoInstall(), { enabled: false })
})

test('turning it off is saved, so the next launch keeps it off', async () => {
  const app = await launch()

  assert.deepEqual(app.writeAutoInstall({ enabled: false }), { enabled: false })
  assert.equal(readFileSync(join(userData, 'auto-update.json'), 'utf8'), '{"enabled":false}')
})

/** Runs the check with an update ready, and counts the restarts asked for. */
async function withUpdateReady(run: (minute: () => Promise<number>) => Promise<void>) {
  mock.timers.enable({ apis: ['setInterval'] })
  let installs = 0

  try {
    ;(await launch()).startAutoInstall({
      ready: () => ({ failedBefore: false }),
      install: () => {
        installs += 1
      },
    })
    await run(async () => {
      mock.timers.tick(60_000)
      await new Promise((resolve) => setImmediate(resolve))

      return installs
    })
  } finally {
    mock.timers.reset()
  }
}

test('a meeting no note holds yet holds the restart, though nobody types; it goes on after', () =>
  withUpdateReady(async (minute) => {
    unsaved = true
    assert.equal(await minute(), 0)
    assert.equal(await minute(), 0)
    unsaved = false
    assert.equal(await minute(), 1)
  }))

test('a restart a window refused is asked for again only after the person comes back', () =>
  withUpdateReady(async (minute) => {
    assert.equal(await minute(), 1)
    assert.equal(await minute(), 1)
    idleSeconds = 5
    assert.equal(await minute(), 1)
    idleSeconds = 3_600
    assert.equal(await minute(), 2)
  }))
