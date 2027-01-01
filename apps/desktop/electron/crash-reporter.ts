// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Crash visibility for the main process. JavaScript errors only add to usage data.
// Native crashes (a V8 out-of-memory abort, a SIGTRAP) kill the process before
// any JavaScript telemetry can run. Crashpad's out-of-process handler writes a
// minidump and uploads it to the backend, which keeps a small metadata record
// of it and not the dump. Packaged builds only.
//
// One setting, "Send crash reports" (default off until the person turns it on,
// saved on this computer), gates the uploads. Turning it off stops them at once;
// turning it on requires a restart. They go to the backend itself. Usage data is
// another choice, in analytics.ts: a yes to one is never a yes to the other.
// Electron itself adds ver, _version, platform and
// process_type; we add arch and a hashed device id for rate limiting only.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { app, crashReporter, ipcMain } from 'electron'

import { captureMainException, startUsageData } from './analytics.ts'
import { apiUrl, isNuphosCloud } from './api-endpoint.ts'
import { authSession } from './auth-session.ts'
import { readDeviceIdentity } from './main/device-identity.ts'
import { isDev } from './main/env.ts'

const settingFile = () => path.join(app.getPath('userData'), 'diagnostics.json')
let sendDiagnostics = false
// The backend Crashpad uploads to. It is read once, at start.
let crashpadApi: string | undefined

export function isDiagnosticsEnabled(): boolean {
  return sendDiagnostics
}

function readSendDiagnostics(): boolean {
  try {
    return (JSON.parse(readFileSync(settingFile(), 'utf8')) as { send?: unknown }).send === true
  } catch {
    return false
  }
}

function applySendDiagnostics(send: boolean): void {
  sendDiagnostics = send
  // Crashpad's destination is fixed at launch. Disable uploads for the rest of
  // this process after an endpoint change or opt-out; restart restores consent.
  if (crashpadApi && (!send || apiUrl() !== crashpadApi)) crashReporter.setUploadToServer(false)
}

/** Saves the setting and applies it now. */
export function setSendDiagnostics(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid diagnostics setting')
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(settingFile(), JSON.stringify({ send: value }), { mode: 0o600 })
  applySendDiagnostics(value)

  return value
}

/**
 * The Crashpad handlers a quit Nuphos left running for these crash dumps. A process Nuphos
 * started that outlives it (a dev server, an agent's tool) inherits its Crashpad connection,
 * which keeps the handler alive, one more after every update (#4708).
 */
function leftoverCrashHandlers(ps: string, dumps: string): number[] {
  return ps
    .split('\n')
    .filter(
      (line) =>
        line.includes('chrome_crashpad_handler') && `${line} `.includes(`--database=${dumps} `),
    )
    .map((line) => Number.parseInt(line, 10))
    .filter((pid) => pid > 0)
}

/** Ends them before this launch starts its own; the instance lock means no running Nuphos uses them. */
function stopLeftoverCrashHandlers(): void {
  if (process.platform === 'win32') return
  try {
    const ps = execFileSync('/bin/ps', ['-A', '-ww', '-o', 'pid=,command='], { encoding: 'utf8' })

    for (const pid of leftoverCrashHandlers(ps, app.getPath('crashDumps'))) {
      try {
        process.kill(pid)
      } catch (error) {
        console.error('[crash-reporter] leftover handler', pid, error)
      }
    }
  } catch (error) {
    console.error('[crash-reporter] leftover handlers', error)
  }
}

export function watchCrashes(): void {
  applySendDiagnostics(readSendDiagnostics())
  startUsageData({
    file: path.join(app.getPath('userData'), 'usage-data.json'),
    version: app.getVersion(),
    isCloud: isNuphosCloud,
    account: () => {
      const { api, userId } = authSession.context()

      return userId === null ? null : JSON.stringify([api, userId])
    },
  })
  ipcMain.on('diagnostics:enabled', (event) => {
    event.returnValue = sendDiagnostics
  })
  authSession.subscribe((next, prev) => {
    if (next.api !== prev.api) applySendDiagnostics(sendDiagnostics)
  })
  // uncaughtExceptionMonitor (not uncaughtException) observes the crash WITHOUT
  // suppressing Node's default print-stack-and-exit behavior.
  process.on('uncaughtExceptionMonitor', (err) => {
    captureMainException(err, { kind: 'uncaught_exception' })
  })
  process.on('unhandledRejection', (reason) => {
    console.error('[unhandledRejection]', reason)
    captureMainException(reason, { kind: 'unhandled_rejection' })
  })
  if (isDev) return
  stopLeftoverCrashHandlers()
  crashReporter.start({
    submitURL: `${apiUrl()}/desktop/crash-reports`,
    uploadToServer: sendDiagnostics,
    // The backend reads a plain multipart body.
    compress: false,
    // At most one upload per hour (macOS / Windows).
    rateLimit: true,
    globalExtra: {
      arch: process.arch,
      device: createHash('sha256').update(readDeviceIdentity().deviceId).digest('hex').slice(0, 32),
    },
  })
  crashpadApi = apiUrl()
}
