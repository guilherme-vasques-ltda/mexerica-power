import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow, systemPreferences } from 'electron'

import { isClockFormat, systemHourCycle } from '../../shared/mexerica/clock-format.ts'

import type { ClockFormat, ClockSettings, HourCycle } from '../../shared/mexerica/clock-format.ts'

const clockPath = () => join(app.getPath('userData'), 'clock-format.json')
let saved: ClockFormat | undefined
let pendingSystem: Promise<HourCycle> | undefined

function readFormat(): ClockFormat {
  saved ??= readStoredFormat()

  return saved
}

function readStoredFormat(): ClockFormat {
  try {
    const value: unknown = JSON.parse(readFileSync(clockPath(), 'utf8'))

    return isClockFormat(value) ? value : 'system'
  } catch {
    return 'system'
  }
}

function command(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 1_500, maxBuffer: 4096, windowsHide: true }, (error, stdout) =>
      resolve(error ? '' : stdout.trim()),
    )
  })
}

export function windowsHourCycle(output: string): HourCycle | undefined {
  const pattern = /sShortTime\s+REG_SZ\s+([^\r\n]+)/i.exec(output)?.[1]
  const symbol = pattern && /[Hh]/.exec(pattern.replace(/'[^']*'/g, ''))?.[0]

  if (symbol === 'H') return 'h23'
  if (symbol === 'h') return 'h12'

  return undefined
}

export function gnomeHourCycle(output: string): HourCycle | undefined {
  if (output === "'24h'") return 'h23'
  if (output === "'12h'") return 'h12'

  return undefined
}

async function readSystem(): Promise<HourCycle> {
  const locale = systemHourCycle(app.getSystemLocale())

  if (process.platform === 'darwin') {
    try {
      if (systemPreferences.getUserDefault('AppleICUForce24HourTime', 'boolean')) return 'h23'
      if (systemPreferences.getUserDefault('AppleICUForce12HourTime', 'boolean')) return 'h12'
    } catch {
      return locale
    }
  }
  if (process.platform === 'win32') {
    const registry = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe')

    return (
      windowsHourCycle(
        await command(registry, [
          'query',
          'HKCU\\Control Panel\\International',
          '/v',
          'sShortTime',
        ]),
      ) ?? locale
    )
  }
  if (
    process.platform === 'linux' &&
    /(?:^|:)gnome(?:$|:)/i.test(process.env.XDG_CURRENT_DESKTOP ?? '')
  ) {
    return (
      gnomeHourCycle(
        await command('/usr/bin/gsettings', ['get', 'org.gnome.desktop.interface', 'clock-format']),
      ) ?? locale
    )
  }

  return locale
}

export async function clockSettings(): Promise<ClockSettings> {
  pendingSystem ??= readSystem().finally(() => {
    pendingSystem = undefined
  })
  const system = await pendingSystem

  return { format: readFormat(), system }
}

export const clockChannels = {
  'mexerica:clock:get': () => clockSettings(),
  'mexerica:clock:set': (_event: unknown, value: unknown) => {
    if (!isClockFormat(value)) throw new Error('Invalid clock format')
    writeFileSync(clockPath(), JSON.stringify(value))
    saved = value
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('mexerica:clock:changed', value)
    }
  },
}
