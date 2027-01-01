// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A few simple settings of this Mac, each one easy to take back. They go by the ways macOS itself
// offers, with no window of System Settings, and count as done only once they are read back.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export type SettingStep = { action: 'setting'; setting: Setting; value: string }
export type SettingResult =
  'done' | 'not_found' | 'protected_app' | 'unconfirmed' | 'failed' | 'invalid_request'

const system = (statement: string) => `tell application id "com.apple.systemevents" to ${statement}`
const onOff = (value: string) => String(value === 'on')
const isOnOff = (value: string) => value === 'on' || value === 'off'

const SETTINGS = {
  dark_mode: {
    fits: isOnOff,
    write: (value: string) => system(`set dark mode of appearance preferences to ${onOff(value)}`),
    read: system('get dark mode of appearance preferences'),
    shows: onOff,
  },
  dock_hidden: {
    fits: isOnOff,
    write: (value: string) => system(`set autohide of dock preferences to ${onOff(value)}`),
    read: system('get autohide of dock preferences'),
    shows: onOff,
  },
  dock_position: {
    fits: (value: string) => ['left', 'bottom', 'right'].includes(value),
    write: (value: string) => system(`set screen edge of dock preferences to ${value}`),
    read: system('get (screen edge of dock preferences) as text'),
    shows: (value: string) => value,
  },
  volume: {
    fits: (value: string) => /^(?:\d{1,2}|100)$/u.test(value),
    write: (value: string) => `set volume output volume ${String(Number(value))}`,
    read: 'output volume of (get volume settings)',
    shows: (value: string) => String(Number(value)),
  },
  muted: {
    fits: isOnOff,
    write: (value: string) => `set volume output muted ${onOff(value)}`,
    read: 'output muted of (get volume settings)',
    shows: onOff,
  },
} as const

export type Setting = keyof typeof SETTINGS
export const MAC_SETTINGS = Object.keys(SETTINGS) as Setting[]

export function readSetting(given: Record<string, unknown>): SettingStep | null {
  const { action, setting, value, ...rest } = given
  const known = MAC_SETTINGS.find((name) => name === setting)

  return action === 'setting' &&
    known &&
    typeof value === 'string' &&
    !Object.keys(rest).length &&
    SETTINGS[known].fits(value)
    ? { action, setting: known, value }
    : null
}

/** The first time, macOS asks the person and answers nothing until they do. */
const LIMIT_MS = 8000
const osascript = async (script: string) =>
  (
    await promisify(execFile)('/usr/bin/osascript', ['-e', script], { timeout: LIMIT_MS })
  ).stdout.trim()

/** macOS moves the sound in steps of its own. */
const CLOSE = 2

export async function setMacSetting(
  { setting, value }: SettingStep,
  run = osascript,
  platform: NodeJS.Platform = process.platform,
): Promise<SettingResult> {
  if (platform !== 'darwin') return 'not_found'
  const { fits, write, read, shows } = SETTINGS[setting]

  if (!fits(value)) return 'invalid_request'
  const wanted = shows(value)

  try {
    await run(write(value))
    const now = await run(read)

    // Such as a monitor that has no volume of its own.
    if (now === 'missing value') return 'not_found'
    if (setting === 'volume')
      return /^\d+$/u.test(now) && Math.abs(Number(now) - Number(wanted)) <= CLOSE
        ? 'done'
        : 'unconfirmed'

    return now === wanted ? 'done' : 'unconfirmed'
  } catch (error) {
    const { stderr, killed } = error as { stderr?: string; killed?: boolean }

    if (killed) return 'unconfirmed'

    // The person, or whoever runs this Mac, does not let Mexerica change it.
    return /-174[34]\b/u.test(stderr ?? '') ? 'protected_app' : 'failed'
  }
}
