import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app } from 'electron'

import { captureMain } from '../analytics.ts'

import { olderDesktopVersion } from './desktop-feed-announcement.ts'
import { logUpdateFailure } from './update-log.ts'

const file = () => join(app.getPath('userData'), 'update-restart.json')

function readRestart() {
  try {
    const value = JSON.parse(readFileSync(file(), 'utf8')) as {
      version?: unknown
      background?: boolean
      at?: number
    }

    return typeof value.version === 'string' ? { ...value, version: value.version } : null
  } catch {
    return null
  }
}

export function restartWasBackground() {
  const attempted = readRestart()

  return (
    attempted?.background === true &&
    typeof attempted.at === 'number' &&
    Date.now() - attempted.at >= 0 &&
    Date.now() - attempted.at < 5 * 60_000
  )
}

/** The version the last restart was meant to install, while this app is older than it. Kept until
 * the app is current, so a failed install is never retried on its own. */
function readFailedRestart(): string | null {
  const attempted = readRestart()

  if (!attempted) return null
  if (olderDesktopVersion(app.getVersion(), attempted.version)) return attempted.version
  try {
    rmSync(file(), { force: true })
  } catch {
    return null
  }

  return null
}

export function reportFailedRestart(): string | null {
  const version = readFailedRestart()

  if (version) {
    captureMain('update_install_failed', { version, current_version: app.getVersion() })
    logUpdateFailure('install', {
      reason: 'install',
      detail: `restart into ${version} came back on ${app.getVersion()}`,
    })
  }

  return version
}

export function rememberRestart(version: string, background: boolean) {
  try {
    writeFileSync(file(), JSON.stringify({ version, background, at: Date.now() }), { mode: 0o600 })

    return true
  } catch {
    return false
  }
}
