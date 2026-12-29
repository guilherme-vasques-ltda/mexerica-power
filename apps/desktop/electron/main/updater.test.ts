// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { before, beforeEach, mock, test } from 'node:test'

import { noteStaged } from '../mexerica/withdrawn-update.ts'

import type { IdleRestartGate } from '../mexerica/restart-gate.ts'
import type * as UpdaterModule from './updater.ts'

const userData = mkdtempSync(join(tmpdir(), 'updater-test-'))
const restartFile = join(userData, 'update-restart.json')

class SignedRefusal extends Error {
  offers: string | null

  constructor(offers: string | null) {
    super('refused')
    this.offers = offers
  }
}

let stagingFails = false
let stagingHangs = false
/** Electron's autoUpdater, which is Squirrel.Mac on macOS. */
const squirrel = Object.assign(new EventEmitter(), {
  /** The separate channel hands the download over only when a restart is wanted. */
  checkForUpdates() {
    if (stagingHangs) return
    setImmediate(() => {
      fake.log.push(`squirrel ${stagingFails ? 'failed' : 'staged'} ${fake.published}`)
      if (stagingFails) squirrel.emit('error', new Error('Squirrel.Mac could not stage the update'))
      else squirrel.emit('update-downloaded')
    })
  },
})
/** The version of the app that is running. */
let cloud = true
let running = '0.113.0'
let checkedProof: string | null = null
let nextProof: string | null = null
let recovering = false

/** electron-updater as far as the app uses it. Like the real one, a check with
 * autoDownload on also downloads, and on macOS every finished download goes to
 * Squirrel.Mac, which stages it a moment later. */
class FakeUpdater extends EventEmitter {
  autoDownload = true
  autoInstallOnAppQuit = false
  channel: string | null = null
  allowPrerelease = false
  allowDowngrade = false
  published = '0.113.1'
  checkFails = false
  checkFailure = 'net::ERR_INTERNET_DISCONNECTED'
  refusal: SignedRefusal | null = null
  stagingFails = false
  log: string[] = []

  async checkForUpdates() {
    this.log.push('check')
    this.emit('checking-for-update')
    await new Promise((resolve) => setImmediate(resolve))
    if (this.checkFails) {
      const error = this.refusal ?? new Error(this.checkFailure)

      this.emit('error', error)
      throw error
    }
    checkedProof = nextProof
    const updateInfo = { version: this.published }
    const isUpdateAvailable = this.published.localeCompare(running, 'en', { numeric: true }) > 0

    this.emit(isUpdateAvailable ? 'update-available' : 'update-not-available', updateInfo)

    return {
      isUpdateAvailable,
      updateInfo,
      downloadPromise: isUpdateAvailable && this.autoDownload ? this.downloadUpdate() : null,
    }
  }

  async downloadUpdate() {
    const version = this.published

    this.log.push(`download ${version}`)
    this.emit('download-progress', { transferred: 10, total: 100, bytesPerSecond: 50 })
    await new Promise((resolve) => setImmediate(resolve))
    this.emit('update-downloaded', { version })
    if (!this.autoInstallOnAppQuit) return []
    setImmediate(() => {
      if (this.stagingFails) {
        this.log.push(`squirrel failed ${version}`)
        squirrel.emit('error', new Error('Squirrel.Mac could not stage the update'))

        return
      }
      this.log.push(`squirrel staged ${version}`)
      squirrel.emit('update-downloaded')
    })

    return []
  }

  quitAndInstall() {
    this.log.push(
      process.env.NUPHOS_UPDATE_RELAUNCH === '1' ? 'quit' : 'quit without the relaunch mark',
    )
  }
}

let fake: FakeUpdater
let updater: typeof UpdaterModule
let loads = 0
const readSignedUpdateFeedMock = mock.fn(() =>
  recovering
    ? {
        clear: () => {
          checkedProof = null
        },
        read: () => checkedProof,
      }
    : null,
)
const startAutoInstallMock = mock.fn()

before(() => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  Object.defineProperty(process, 'arch', { value: 'arm64' })
  mock.module('electron', {
    namedExports: {
      app: { getVersion: () => running, getPath: () => userData },
      autoUpdater: squirrel,
      // Every state the app shows goes into the log, in order with the update work.
      BrowserWindow: {
        getAllWindows: () => [
          {
            webContents: {
              send: (_channel: string, state: { kind: string }) =>
                fake.log.push(`show ${state.kind}`),
            },
          },
        ],
      },
    },
  })
  mock.module('electron-updater', {
    defaultExport: {
      get autoUpdater() {
        return fake
      },
    },
  })
  mock.module('../mexerica/default-server.ts', { namedExports: { onDefaultServer: () => cloud } })
  mock.module('../mexerica/signed-update-feed.ts', {
    namedExports: {
      readSignedUpdateFeed: readSignedUpdateFeedMock,
      unsignedFeed: (err: Error) => err.message.includes('not signed'),
      SignedRefusal,
    },
  })
  // A build that has a release feed; the shipped switch is covered in mexerica/release-channel.test.ts.
  mock.module('../mexerica/release-channel.ts', { namedExports: { UPDATES_ENABLED: true } })
  mock.module('../analytics.ts', {
    namedExports: { captureMain: mock.fn(), captureMainException: mock.fn() },
  })
  mock.module('./window-session.ts', { namedExports: { markAppQuitting: mock.fn() } })
  // The idle restart polls powerMonitor once a minute; these tests restart by hand.
  mock.module('./auto-update-electron.ts', {
    namedExports: { startAutoInstall: startAutoInstallMock, stopAutoInstall: mock.fn() },
  })
})

beforeEach(() => {
  cloud = true
  running = '0.113.0'
  recovering = false
  checkedProof = null
  nextProof = null
  rmSync(restartFile, { force: true })
})

/** A fresh app launch: a new updater module, its events wired, one poll run. */
async function launch() {
  fake = new FakeUpdater()
  squirrel.removeAllListeners()
  noteStaged(null)
  // Squirrel errors also reach electron-updater, as MacUpdater forwards them.
  squirrel.on('error', (error: Error) => fake.emit('error', error))
  loads += 1
  updater = (await import(`./updater.ts?launch=${String(loads)}`)) as typeof updater
  await updater.initAutoUpdaterEvents()
  updater.checkForUpdates()
  await settle()
}

async function settle() {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve))
}

async function launchWithReadyUpdate() {
  await launch()
  assert.partialDeepStrictEqual(updater.getUpdaterState(), { kind: 'ready', version: '0.113.1' })
  fake.log = []
}

test('a staged update requires a fresh check before an explicit or automatic install', async () => {
  recovering = true
  nextProof = 'initial policy and feed'
  await launch()
  assert.equal(updater.getUpdaterState().kind, 'ready')
  assert.equal(fake.autoInstallOnAppQuit, false)
  assert.ok(!fake.log.some((line) => line.startsWith('squirrel staged')))
  fake.checkFails = true
  fake.checkFailure = 'Desktop updates are temporarily revoked'
  updater.installUpdate()
  await settle()
  assert.equal(updater.getUpdaterState().kind, 'idle')
  assert.ok(!fake.log.includes('quit'))
  assert.ok(!existsSync(restartFile))
})

test('same-version updates from different recovery policies are downloaded again', async () => {
  recovering = true
  nextProof = 'initial policy and feed'
  await launch()
  nextProof = 'replacement policy and feed'
  updater.checkForUpdates()
  await settle()
  assert.equal(fake.log.filter((line) => line === 'download 0.113.1').length, 2)
  assert.equal(updater.getUpdaterState().kind, 'ready')
  updater.installUpdate()
  await settle()
  assert.ok(fake.log.includes('quit'))
})

type AutoInstall = {
  ready: () => { version: string } | null
  install: (version: string, gate: IdleRestartGate) => Promise<boolean>
}

/** What the idle restart is given, with an update ready. */
async function idleRestart() {
  await launch()
  updater.startUpdatePolling()
  await settle()
  updater.stopUpdatePolling()
  fake.log = []

  return startAutoInstallMock.mock.calls.at(-1)?.arguments[0] as unknown as AutoInstall
}

const idleGate = (verify = true, stillIdle = true): IdleRestartGate => ({
  stillIdle: () => stillIdle,
  verify: async () => verify,
})

test('an idle Mac restarts into an update staged on the legacy channel, after asking the feed', async () => {
  const auto = await idleRestart()

  assert.equal(auto.ready()?.version, '0.113.1')
  assert.equal(await auto.install('0.113.1', idleGate()), true)
  assert.deepEqual(fake.log, ['check', 'quit'])
})

test('work found after the feed answers, or no answer, keeps the app open and the update ready', async () => {
  const auto = await idleRestart()

  assert.equal(await auto.install('0.113.1', idleGate(false)), false)
  assert.equal(await auto.install('0.113.1', idleGate(true, false)), false)
  fake.checkFails = true
  assert.equal(await auto.install('0.113.1', idleGate()), false)
  assert.equal(fake.log.includes('quit'), false)
  assert.equal(existsSync(restartFile), false)
  assert.equal(updater.getUpdaterState().kind, 'ready')
})

/** An idle gate that answers each check in turn. */
const gateAnswering = (...answers: boolean[]): IdleRestartGate => ({
  stillIdle: () => true,
  verify: async () => answers.shift() ?? false,
})

test('on the separate channel a Mac stages the update, and restarts only if still idle', async () => {
  recovering = true
  nextProof = 'mac policy and feed'
  const auto = await idleRestart()

  assert.equal(await auto.install('0.113.1', gateAnswering(false)), false)
  await settle()
  assert.deepEqual(fake.log, ['check'])
  // The person came back while Squirrel.Mac took it: the app stays, with the update still on offer.
  fake.log = []
  assert.equal(await auto.install('0.113.1', gateAnswering(true, false)), false)
  await settle()
  assert.deepEqual(fake.log, ['check', 'squirrel staged 0.113.1'])
  assert.equal(updater.getUpdaterState().kind, 'ready')
  assert.equal(existsSync(restartFile), false)
  // Already staged, it is not handed over again.
  fake.log = []
  assert.equal(await auto.install('0.113.1', gateAnswering(true, true)), true)
  assert.deepEqual(fake.log, ['check', 'quit'])
})

test('a newer update replaces the one a Mac had already staged', async () => {
  recovering = true
  nextProof = 'first'
  const auto = await idleRestart()

  assert.equal(await auto.install('0.113.1', gateAnswering(true, false)), false)
  await settle()
  fake.published = '0.113.2'
  nextProof = 'second'
  updater.checkForUpdates()
  await settle()
  // Staged as soon as it is downloaded, so quitting never installs the older one.
  assert.ok(fake.log.includes('squirrel staged 0.113.2'))
  fake.log = []
  await updater.installUpdate()
  assert.deepEqual(fake.log, ['check', 'quit'])
})

/** The separate channel on a Mac that already handed 0.113.1 to Squirrel.Mac, with the app left open. */
async function stagedAndOpen() {
  recovering = true
  nextProof = 'first'
  const auto = await idleRestart()

  assert.equal(await auto.install('0.113.1', gateAnswering(true, false)), false)
  await settle()
  fake.log = []
}

const poll = async () => {
  updater.checkForUpdates()
  await settle()
}

test('a staged update withdrawn meanwhile is said, and only a signed answer says it', async () => {
  await stagedAndOpen()
  fake.checkFails = true
  await poll()
  assert.equal(updater.getUpdaterState().kind, 'error')

  // The words alone, as in the body of a server error, prove nothing.
  fake.checkFailure = 'HTTP 500: Desktop updates are temporarily revoked'
  await poll()
  assert.equal(updater.getUpdaterState().kind, 'error')

  fake.refusal = new SignedRefusal(null)
  await poll()
  assert.deepEqual(updater.getUpdaterState(), { kind: 'withdrawn', version: '0.113.1' })

  // Losing the network later does not take the warning back.
  fake.refusal = null
  fake.log = []
  await poll()
  assert.deepEqual(updater.getUpdaterState(), { kind: 'withdrawn', version: '0.113.1' })
  assert.ok(!fake.log.includes('show checking'))
})

test('an update Squirrel.Mac finishes taking after the wait ran out is still known to be staged', async (t) => {
  recovering = true
  nextProof = 'slow'
  const auto = await idleRestart()

  stagingHangs = true
  t.mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const install = auto.install('0.113.1', gateAnswering(true, true))

    await settle()
    t.mock.timers.tick(5 * 60_000)
    await assert.rejects(install, /took too long/)
  } finally {
    t.mock.timers.reset()
    stagingHangs = false
  }
  assert.ok(!fake.log.includes('quit'))
  squirrel.emit('update-downloaded')
  await settle()
  fake.checkFails = true
  fake.refusal = new SignedRefusal(null)
  await poll()
  assert.deepEqual(updater.getUpdaterState(), { kind: 'withdrawn', version: '0.113.1' })
})

test('an announcement that no longer offers the staged update says so', async () => {
  await stagedAndOpen()
  fake.published = running
  nextProof = 'second'
  await poll()
  assert.deepEqual(updater.getUpdaterState(), { kind: 'withdrawn', version: '0.113.1' })
})

test('an announcement taken back to an older version says so, and offers nothing', async () => {
  await stagedAndOpen()
  fake.checkFails = true
  fake.refusal = new SignedRefusal('0.112.0')
  await poll()
  assert.deepEqual(updater.getUpdaterState(), { kind: 'withdrawn', version: '0.113.1' })
  assert.ok(!fake.log.some((line) => line.startsWith('download')))
})

test('an update revoked while the newer one downloads is not handed to Squirrel.Mac', async () => {
  await stagedAndOpen()
  fake.published = '0.113.2'
  nextProof = 'second'
  fake.once('update-downloaded', () => {
    fake.checkFails = true
    fake.refusal = new SignedRefusal(null)
  })
  await poll()
  assert.deepEqual(updater.getUpdaterState(), { kind: 'withdrawn', version: '0.113.1' })
  assert.ok(!fake.log.includes('squirrel staged 0.113.2'))
})

test('Restart on a withdrawn staged update does not restart, and says it was withdrawn', async () => {
  await stagedAndOpen()
  fake.checkFails = true
  fake.refusal = new SignedRefusal(null)
  await updater.installUpdate()
  assert.deepEqual(updater.getUpdaterState(), { kind: 'withdrawn', version: '0.113.1' })
  assert.ok(!fake.log.includes('quit'))
})

test('the right version takes the place of the staged one as soon as it is downloaded', async () => {
  await stagedAndOpen()
  fake.published = '0.113.2'
  nextProof = 'second'
  await poll()
  assert.partialDeepStrictEqual(updater.getUpdaterState(), { kind: 'ready', version: '0.113.2' })
  assert.ok(fake.log.includes('squirrel staged 0.113.2'))
})

test('opening the app asks at once, and offers only a version newer than the installed one', async () => {
  recovering = true
  nextProof = 'policy'
  await launch()
  updater.startUpdatePolling()
  await settle()
  updater.stopUpdatePolling()
  assert.partialDeepStrictEqual(updater.getUpdaterState(), { kind: 'ready', version: '0.113.1' })
  running = '0.113.2'
  await launch()
  assert.equal(updater.getUpdaterState().kind, 'up-to-date')
})

test('an update a Mac cannot stage leaves the app open, and Restart says so', async () => {
  recovering = true
  nextProof = 'unstageable'
  stagingFails = true
  try {
    const auto = await idleRestart()

    await assert.rejects(auto.install('0.113.1', gateAnswering(true, true)))
    assert.equal(updater.getUpdaterState().kind, 'ready')
    await updater.installUpdate()
    assert.equal(updater.getUpdaterState().kind, 'error')
    assert.equal(fake.log.includes('quit'), false)
  } finally {
    stagingFails = false
  }
})

test('elsewhere, a separate-channel update revoked since the download is not installed', async () => {
  Object.defineProperty(process, 'platform', { value: 'win32' })
  try {
    recovering = true
    nextProof = 'policy and feed'
    const auto = await idleRestart()

    assert.equal(auto.ready()?.version, '0.113.1')
    nextProof = null
    assert.equal(await auto.install('0.113.1', idleGate()), false)
    assert.equal(fake.log.includes('quit'), false)
    assert.equal(updater.getUpdaterState().kind, 'idle')
  } finally {
    Object.defineProperty(process, 'platform', { value: 'darwin' })
  }
})

const recordedRestart = () =>
  (JSON.parse(readFileSync(restartFile, 'utf8')) as { version: string }).version

test('a packaged smoke does not initialize, poll, download or install updates', async () => {
  const previousE2E = process.env.NUPHOS_E2E
  const previousSmokeHome = process.env.MEXERICA_SMOKE_HOME
  const feedCalls = readSignedUpdateFeedMock.mock.callCount()
  const autoInstallCalls = startAutoInstallMock.mock.callCount()

  process.env.NUPHOS_E2E = '1'
  process.env.MEXERICA_SMOKE_HOME = userData
  fake = new FakeUpdater()
  try {
    const launchPath = './updater.ts?packaged-smoke'
    const smokeUpdater = (await import(launchPath)) as typeof updater

    try {
      await smokeUpdater.initAutoUpdaterEvents()
      smokeUpdater.startUpdatePolling()
      smokeUpdater.checkForUpdates()
      await settle()
      smokeUpdater.installUpdate()
      assert.equal(readSignedUpdateFeedMock.mock.callCount(), feedCalls)
      assert.equal(startAutoInstallMock.mock.callCount(), autoInstallCalls)
      assert.equal(fake.autoInstallOnAppQuit, false)
      assert.deepEqual(fake.log, [])
      assert.deepEqual(smokeUpdater.getUpdaterState(), { kind: 'idle' })
      assert.equal(existsSync(restartFile), false)
    } finally {
      smokeUpdater.stopUpdatePolling()
    }
  } finally {
    if (previousE2E === undefined) delete process.env.NUPHOS_E2E
    else process.env.NUPHOS_E2E = previousE2E
    if (previousSmokeHome === undefined) delete process.env.MEXERICA_SMOKE_HOME
    else process.env.MEXERICA_SMOKE_HOME = previousSmokeHome
  }
})

test('an update is offered only once Squirrel.Mac has staged it', async () => {
  await launch()

  assert.deepEqual(fake.log, [
    'show checking',
    'check',
    'show available',
    'download 0.113.1',
    'show downloading',
    'squirrel staged 0.113.1',
    'show ready',
  ])
})

test('restart with no check, download or Squirrel staging in flight', async () => {
  await launchWithReadyUpdate()
  updater.installUpdate()

  assert.deepEqual(fake.log, ['quit'])
  assert.equal(recordedRestart(), '0.113.1')
})

test('a check while an update is ready, with nothing newer, leaves it on offer', async () => {
  await launchWithReadyUpdate()
  updater.checkForUpdates()
  await settle()

  assert.deepEqual(fake.log, ['check'])
  assert.equal(updater.getUpdaterState().kind, 'ready')
})

test('a failed check while an update is ready leaves it on offer', async () => {
  await launchWithReadyUpdate()
  fake.checkFails = true
  updater.checkForUpdates()
  await settle()

  assert.equal(updater.getUpdaterState().kind, 'ready')
})

test('a feed without a valid signature updates nothing and points to the site', async () => {
  running = '0.113.1'
  await launch()
  fake.checkFails = true
  updater.checkForUpdates()
  await settle()

  assert.deepEqual(updater.getUpdaterState(), {
    kind: 'error',
    installerUrl: null,
    reason: 'offline',
    detail: 'net::ERR_INTERNET_DISCONNECTED',
  })

  fake.checkFailure = 'The update feed /desktop/stable/latest-mac.yml is not signed'
  fake.log = []
  updater.checkForUpdates()
  await settle()

  assert.deepEqual(updater.getUpdaterState(), {
    kind: 'error',
    installerUrl: 'https://www.mexerica.app',
    reason: 'feed',
    detail: 'The update feed /desktop/stable/latest-mac.yml is not signed',
  })
  assert.equal(
    fake.log.some((line) => line.startsWith('download')),
    false,
  )
})

test('a newer release downloads in the background, and the restart installs it', async () => {
  await launchWithReadyUpdate()
  fake.published = '0.113.2'
  updater.checkForUpdates()
  await settle()
  updater.installUpdate()

  assert.deepEqual(fake.log, [
    'check',
    'show available',
    'download 0.113.2',
    'show downloading',
    'squirrel staged 0.113.2',
    'show ready',
    'quit',
  ])
  assert.equal(recordedRestart(), '0.113.2')
})

test('no restart while the newer release is still downloading or staging', async () => {
  await launchWithReadyUpdate()
  fake.published = '0.113.2'
  updater.checkForUpdates()
  // electron-updater has the download, Squirrel.Mac does not have it yet.
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  updater.installUpdate()

  assert.equal(fake.log.includes('quit'), false)
  assert.equal(updater.getUpdaterState().kind, 'downloading')
})

test('Squirrel.Mac fails to stage: an error, and nothing to restart into', async () => {
  await launchWithReadyUpdate()
  fake.stagingFails = true
  fake.published = '0.113.2'
  updater.checkForUpdates()
  await settle()
  updater.installUpdate()

  assert.equal(updater.getUpdaterState().kind, 'error')
  assert.equal(fake.log.includes('quit'), false)
  assert.equal(existsSync(restartFile), false)
})

test('a poll and a click at once run one check', async () => {
  await launchWithReadyUpdate()
  fake.published = '0.113.2'
  updater.checkForUpdates()
  updater.checkForUpdates()
  await settle()

  assert.deepEqual(
    fake.log.filter((step) => !step.startsWith('show')),
    ['check', 'download 0.113.2', 'squirrel staged 0.113.2'],
  )
})

test('a restart that comes back older keeps the failed version across launches', async () => {
  await launchWithReadyUpdate()
  updater.installUpdate()
  // The installer failed: the next launch still runs 0.113.0.
  await launch()

  assert.deepEqual(updater.getUpdaterState(), {
    kind: 'ready',
    version: '0.113.1',
    installerUrl: 'https://www.mexerica.app',
  })
  assert.equal(existsSync(restartFile), true)
  await launch()
  assert.deepEqual(updater.getUpdaterState(), {
    kind: 'ready',
    version: '0.113.1',
    installerUrl: 'https://www.mexerica.app',
  })
})

test('a launch on the target or a newer version is not a failed restart', async () => {
  for (const version of ['0.113.1', '0.113.2', '0.114.0']) {
    running = '0.113.0'
    await launchWithReadyUpdate()
    updater.installUpdate()
    // Installed as planned, or upgraded by hand past it.
    running = version
    await launch()

    assert.equal(updater.getUpdaterState().kind, 'up-to-date')
    assert.equal(existsSync(restartFile), false)
  }
})

test('a self-hosted launch does not check or download Cloud updates', async () => {
  cloud = false
  await launch()
  assert.deepEqual(fake.log, [])
  assert.equal(updater.getUpdaterState().kind, 'idle')
})

test('switching away from Cloud prevents subsequent checks and installs', async () => {
  await launchWithReadyUpdate()
  cloud = false
  updater.checkForUpdates()
  updater.installUpdate()
  await settle()
  assert.deepEqual(fake.log, [])
})

test('switching away during a check does not start its download', async () => {
  await launchWithReadyUpdate()
  fake.published = '0.113.2'
  updater.checkForUpdates()
  cloud = false
  await settle()
  assert.deepEqual(fake.log, ['check'])
})

test('checkForUpdates before initAutoUpdaterEvents configures channel, signed feed, and listeners idempotently', async () => {
  fake = new FakeUpdater()
  squirrel.removeAllListeners()
  squirrel.on('error', (error: Error) => fake.emit('error', error))
  loads += 1
  updater = (await import(`./updater.ts?launch=${String(loads)}`)) as typeof updater

  const feedCallsBefore = readSignedUpdateFeedMock.mock.callCount()
  const settled = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for updater check')), 5000)

    updater.watchUpdater(() => {
      const { kind } = updater.getUpdaterState()

      if (kind === 'ready' || kind === 'error' || kind === 'up-to-date') {
        clearTimeout(timer)
        resolve()
      }
    })
  })

  updater.checkForUpdates()
  await settled

  assert.equal(fake.channel, 'latest')
  assert.equal(fake.allowPrerelease, false)
  assert.equal(fake.allowDowngrade, false)
  assert.equal(fake.autoDownload, false)
  assert.equal(fake.autoInstallOnAppQuit, true)
  assert.equal(readSignedUpdateFeedMock.mock.callCount(), feedCallsBefore + 1)
  assert.equal(fake.listenerCount('download-progress'), 1)
  assert.equal(fake.listenerCount('error'), 1)
  assert.partialDeepStrictEqual(updater.getUpdaterState(), { kind: 'ready', version: '0.113.1' })
  assert.deepEqual(fake.log, [
    'show checking',
    'check',
    'show available',
    'download 0.113.1',
    'show downloading',
    'squirrel staged 0.113.1',
    'show ready',
  ])

  await updater.initAutoUpdaterEvents()
  assert.equal(readSignedUpdateFeedMock.mock.callCount(), feedCallsBefore + 1)
  assert.equal(fake.listenerCount('download-progress'), 1)
  assert.equal(fake.listenerCount('error'), 1)
})
