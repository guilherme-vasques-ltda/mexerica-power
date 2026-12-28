// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { join } from 'node:path'

import { app, BrowserWindow } from 'electron'

import { PRODUCT_SITE_URL } from '../../src/mexerica/product-urls.ts'
import { captureMain, captureMainException } from '../analytics.ts'
import { onDefaultServer } from '../mexerica/default-server.ts'
import { UPDATES_ENABLED } from '../mexerica/release-channel.ts'
import { canRestartInBackground, restartIntoUpdate, stagedByOs } from '../mexerica/restart-into-update.ts'
import { reportFailedRestart } from '../mexerica/restart-state.ts'
import { unsignedFeed, readSignedUpdateFeed } from '../mexerica/signed-update-feed.ts'
import { describeUpdateFailure } from '../mexerica/update-failure.ts'
import { logUpdateFailure } from '../mexerica/update-log.ts'

import { startAutoInstall, stopAutoInstall } from './auto-update-electron.ts'
import { isDev, packagedSmokeHome } from './env.ts'
import { checkedUpdate, configureStableUpdateChannel } from './updater-channel.ts'
import {
  classifyUpdaterError,
  createUpdaterErrorDedupe,
  updaterTelemetryError,
} from './updater-error.ts'

import type { UpdaterState } from '../../src/types/team.ts'
import type { SignedFeedProof } from '../mexerica/signed-update-feed.ts'
import type { IdleRestartGate } from '../mexerica/restart-gate.ts'
import type { UpdatePhase } from '../mexerica/update-failure.ts'
import type { AppUpdater } from 'electron-updater'

const isPackagedSmoke = packagedSmokeHome() !== undefined

let loadedUpdater: AppUpdater | null = null
let signedFeed: SignedFeedProof | null = null
let readyProof: string | null = null
let updaterPromise: Promise<AppUpdater> | null = null
let eventsInitPromise: Promise<void> | null = null
let eventsInitialized = false

async function loadAutoUpdater(): Promise<AppUpdater> {
  if (loadedUpdater) return loadedUpdater
  updaterPromise ??= import('electron-updater')
    .then((mod) => {
      const m = mod as { default?: { autoUpdater?: AppUpdater }; autoUpdater?: AppUpdater }
      const resolved = m.default?.autoUpdater ?? m.autoUpdater

      if (!resolved) throw new Error('electron-updater did not export autoUpdater')
      loadedUpdater = resolved

      return resolved
    })
    .catch((err: unknown) => {
      updaterPromise = null
      throw err
    })

  return updaterPromise
}

let updaterState: UpdaterState = { kind: 'idle' }
let updaterCheckTimer: ReturnType<typeof setInterval> | null = null
let lastProgressAt = 0
/** The version the last restart was meant to install, when the app came back older. */
let failedVersion: string | null = null

const watchers = new Set<() => void>()

/** Updates need a release feed of this product's own, on the default backend. */
const updatesOn = () => !isPackagedSmoke && UPDATES_ENABLED && onDefaultServer()

function setUpdaterState(next: UpdaterState) {
  updaterState = next
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('updater:status', next)
  }
  for (const watcher of watchers) watcher()
}

/** Calls `changed` on every state change, download progress included. */
export function watchUpdater(changed: () => void) {
  watchers.add(changed)
}

/** The staged update, and whether the last restart into it came back on the old version. */
export function readyUpdate(): { failedBefore: boolean } | null {
  return updatesOn() && updaterState.kind === 'ready'
    ? { failedBefore: updaterState.installerUrl !== null }
    : null
}

export function getUpdaterState(): UpdaterState {
  return updaterState
}

/** The check under way, so a poll and a click don't start a second one. */
let update: Promise<void> | null = null

/** Checks for a release newer than this app and downloads it, unless it is the
 * update already ready. It runs while an update is ready too, so a restart
 * installs the newest release without downloading anything then. electron-updater
 * skips unpacked builds; a failure also emits 'error', which reports telemetry. */
export function checkForUpdates() {
  if (!updatesOn()) return
  update ??= downloadNewest().finally(() => {
    update = null
  })
}

/** The state follows this flow, not electron-updater's events: those fire for
 * every check, and on macOS 'update-downloaded' fires before Squirrel.Mac has the
 * update, so a restart then would wait on Squirrel with nothing on screen. */
async function downloadNewest() {
  let phase: UpdatePhase = 'check'
  const ready = updaterState.kind === 'ready' ? updaterState.version : null

  // An update that is ready stays on offer while the check runs.
  if (!ready) setUpdaterState({ kind: 'checking' })
  try {
    if (!eventsInitialized) await initAutoUpdaterEvents()
    const autoUpdater = loadedUpdater ?? (await loadAutoUpdater())
    const { version, proof } = await checkedUpdate(autoUpdater, signedFeed)

    if (!updatesOn()) return

    if (!version || (signedFeed && !proof)) {
      if (!ready || signedFeed) setUpdaterState({ kind: 'up-to-date' })

      return
    }
    if (version === ready && proof === readyProof) return
    phase = 'download'
    lastProgressAt = 0
    setUpdaterState({ kind: 'available', version })
    await Promise.all([autoUpdater.downloadUpdate(), signedFeed ? undefined : stagedByOs()])
    readyProof = proof
    captureMain('update_downloaded', { version })
    setUpdaterState({
      kind: 'ready',
      version,
      installerUrl: version === failedVersion ? PRODUCT_SITE_URL : null,
    })
  } catch (err) {
    const failure = describeUpdateFailure(err, phase)

    logUpdateFailure(phase, failure)
    // Only the legacy channel keeps a ready update when a check fails.
    if (signedFeed || updaterState.kind !== 'ready')
      setUpdaterState({
        kind: 'error',
        installerUrl: unsignedFeed(err) ? PRODUCT_SITE_URL : null,
        ...failure,
      })
  }
}

/** Restarts into the ready update. It is ready only once it is staged, so the
 * restart starts with no update work in flight. */
export async function installUpdate() {
  if (!updatesOn() || updaterState.kind !== 'ready' || !loadedUpdater) return
  const version = updaterState.version

  if (update) await update
  if (!updatesOn() || updaterState.kind !== 'ready' || updaterState.version !== version) return
  if (!signedFeed) {
    restartIntoUpdate(loadedUpdater, version, false)

    return
  }

  await installVerified(version)
}

function autoReady() {
  return updaterState.kind === 'ready' &&
    updatesOn() &&
    canRestartInBackground(signedFeed !== null) &&
    (!signedFeed || readyProof)
    ? { version: updaterState.version, failedBefore: updaterState.installerUrl !== null }
    : null
}

function installVerified(version: string, gate?: IdleRestartGate): Promise<boolean> {
  if (update || !loadedUpdater) return Promise.resolve(false)
  if (gate && (autoReady()?.version !== version || !gate.stillIdle())) return Promise.resolve(false)
  const install = confirmInstall(loadedUpdater, signedFeed, version, gate)

  update = install
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => {
      update = null
    })

  return install
}

/** Asks the feed again, so a release withdrawn since the download is not installed. */
async function confirmInstall(
  updater: AppUpdater,
  feed: SignedFeedProof | null,
  version: string,
  gate?: IdleRestartGate,
) {
  const live = await checkedUpdate(updater, feed).catch(() => null)

  if (
    !updatesOn() ||
    live?.version !== version ||
    (feed && (!live.proof || live.proof !== readyProof))
  ) {
    if (feed) setUpdaterState({ kind: 'idle' })

    return false
  }
  if (gate && (!(await gate.verify()) || !gate.stillIdle() || !updatesOn())) return false

  return restartIntoUpdate(updater, version, Boolean(gate))
}

export function startUpdatePolling() {
  if (isDev || isPackagedSmoke || updaterCheckTimer) return
  checkForUpdates()
  updaterCheckTimer = setInterval(checkForUpdates, 5 * 60 * 1000)
  startAutoInstall({ ready: autoReady, install: installVerified })
}

export function stopUpdatePolling() {
  stopAutoInstall()
  if (!updaterCheckTimer) return
  clearInterval(updaterCheckTimer)
  updaterCheckTimer = null
}

export function initAutoUpdaterEvents(): Promise<void> {
  if (isPackagedSmoke) return Promise.resolve()
  eventsInitPromise ??= (async () => {
    const shouldCaptureError = createUpdaterErrorDedupe()

    failedVersion = reportFailedRestart()
    const autoUpdater = await loadAutoUpdater()

    configureStableUpdateChannel(autoUpdater)
    signedFeed =
      readSignedUpdateFeed(
        autoUpdater,
        join(app.getPath('userData'), 'mexerica-update-feed.json'),
      ) ?? null
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = signedFeed === null
    autoUpdater.on('download-progress', (p) => {
      // Progress fires many times a second; about once a second is enough to read.
      const now = Date.now()

      if (
        (updaterState.kind !== 'available' && updaterState.kind !== 'downloading') ||
        now - lastProgressAt < 1000
      )
        return
      lastProgressAt = now
      setUpdaterState({
        kind: 'downloading',
        version: updaterState.version,
        transferred: p.transferred,
        total: p.total,
        bytesPerSecond: p.bytesPerSecond,
      })
    })
    autoUpdater.on('error', (err) => {
      const category = classifyUpdaterError(err.message)

      logUpdateFailure('check', describeUpdateFailure(err, 'check'))

      if (shouldCaptureError(category)) {
        captureMainException(updaterTelemetryError(err), {
          kind: 'auto_updater_error',
          updater_error_category: category,
          current_version: app.getVersion(),
          platform: process.platform,
          arch: process.arch,
          $exception_fingerprint: `desktop_updater:${category}`,
        })
      }
    })
    eventsInitialized = true
  })().catch((err: unknown) => {
    eventsInitPromise = null
    throw err
  })

  return eventsInitPromise
}
