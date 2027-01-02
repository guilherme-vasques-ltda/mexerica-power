// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A few simple settings of this Mac. Each one runs a fixed script of macOS, with no window of System
// Settings, counts as done only once it is read back, and can be put back with "undo".
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export type MacSettingStep = { action: 'mac_setting'; setting: MacSetting; value: string }
export type MacSettingResult = 'done' | 'not_found' | 'protected_app' | 'unconfirmed' | 'failed'
export type SettingBack = 'done' | 'changed' | 'unsure'

export type VolumeAction = 'up' | 'down' | 'mute' | 'unmute'

/** About two presses of the volume key. */
const STEP = 12
/** macOS moves the sound in steps of its own. */
const CLOSE = 2
const KEEP_MS = 10 * 60_000
const MAX_KEPT = 20
const SOUND_MS = 3000
/** The first time, macOS asks the person and answers nothing until they do. */
const ASKS_MS = 60_000
const LOOKS_MS = [0, 150, 400]

const system = (statement: string) => `tell application id "com.apple.systemevents" to ${statement}`
const isOnOff = (value: string) => value === 'on' || value === 'off'
const onOff = { fits: isOnOff, next: (value: string) => String(value === 'on') }
const isLevel = (value: string) => /^(?:\d{1,2}|100)$/u.test(value)

/** `write` only takes what `next` gives, or what `read` gave and `holds` accepts. */
const SETTINGS = {
  dark_mode: {
    ...onOff,
    write: (to: string) => system(`set dark mode of appearance preferences to ${to}`),
    read: system('get dark mode of appearance preferences'),
  },
  dock_hidden: {
    ...onOff,
    write: (to: string) => system(`set autohide of dock preferences to ${to}`),
    read: system('get autohide of dock preferences'),
  },
  muted: {
    ...onOff,
    write: (to: string) => `set volume output muted ${to}`,
    read: 'output muted of (get volume settings)',
  },
  volume: {
    fits: (value: string) => value === 'up' || value === 'down' || isLevel(value),
    next: (value: string, now: string) =>
      value === 'up' || value === 'down'
        ? String(Math.min(100, Math.max(0, Number(now) + (value === 'up' ? STEP : -STEP))))
        : String(Number(value)),
    write: (to: string) => `set volume output volume ${to}`,
    read: 'output volume of (get volume settings)',
  },
} as const

export type MacSetting = keyof typeof SETTINGS
export const MAC_SETTINGS = Object.keys(SETTINGS) as MacSetting[]

const isSound = (setting: MacSetting) => setting === 'volume' || setting === 'muted'
const holds = (setting: MacSetting, state: string) =>
  setting === 'volume' ? isLevel(state) : state === 'true' || state === 'false'
const same = (setting: MacSetting, a: string, b: string) =>
  setting === 'volume' ? Math.abs(Number(a) - Number(b)) <= CLOSE : a === b

const change = (setting: MacSetting, value: string): MacSettingStep => ({
  action: 'mac_setting',
  setting,
  value,
})
export const VOLUME_STEPS: Readonly<Record<VolumeAction, MacSettingStep>> = {
  up: change('volume', 'up'),
  down: change('volume', 'down'),
  mute: change('muted', 'on'),
  unmute: change('muted', 'off'),
}

export function readMacSetting(given: Record<string, unknown>): MacSettingStep | null {
  const { action, setting, value, ...rest } = given
  const known = MAC_SETTINGS.find((name) => name === setting)

  return action === 'mac_setting' &&
    known &&
    typeof value === 'string' &&
    !Object.keys(rest).length &&
    SETTINGS[known].fits(value)
    ? { action, setting: known, value }
    : null
}

const osascript = async (script: string, timeout: number) =>
  (await promisify(execFile)('/usr/bin/osascript', ['-e', script], { timeout })).stdout.trim()

type State = Partial<Record<MacSetting, string>>
type Kept = { setting: MacSetting; before: State; after: State; at: number }

export function createMacSettings({
  run = osascript,
  platform = process.platform,
  soundBack = async () => {},
  now = () => performance.now(),
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}: {
  run?: (script: string, timeout: number) => Promise<string>
  platform?: NodeJS.Platform
  /** Settles once the sound lowered while the person talked is back. */
  soundBack?: () => Promise<void>
  now?: () => number
  wait?: (ms: number) => Promise<void>
} = {}) {
  let kept: Kept[] = []
  let busy: Promise<unknown> = Promise.resolve()

  const ask = (setting: MacSetting, script: string) =>
    run(script, isSound(setting) ? SOUND_MS : ASKS_MS)

  /** What it is now. Null for an output with no volume of its own, such as some monitors. */
  async function look(setting: MacSetting) {
    const state = await ask(setting, SETTINGS[setting].read)

    return holds(setting, state) ? state : null
  }

  async function shows(setting: MacSetting, wanted: string) {
    for (const ms of LOOKS_MS) {
      if (ms) await wait(ms)
      const state = await look(setting).catch(() => null)

      if (state !== null && same(setting, state, wanted)) return state
    }

    return null
  }

  /** One at a time: what one reads is not what another is about to change. */
  function inTurn<T>(act: () => Promise<T>): Promise<T> {
    const next = busy.then(act)

    busy = next.catch(() => {})

    return next
  }

  async function change({ setting, value }: MacSettingStep): Promise<MacSettingResult> {
    const { next, write } = SETTINGS[setting]

    if (isSound(setting)) await soundBack()
    const before: State = {}

    try {
      const state = await look(setting)

      if (state === null) return 'not_found'
      before[setting] = state
      // A new volume is there to be heard, also when the sound was off.
      if (setting === 'volume') before.muted = (await look('muted')) ?? undefined
    } catch (error) {
      const { stderr, killed } = error as { stderr?: string; killed?: boolean }

      // The person, or whoever runs this Mac, does not let Mexerica change it, or did not answer.
      return /-174[34]\b/u.test(stderr ?? '') || (killed && !isSound(setting))
        ? 'protected_app'
        : 'failed'
    }
    const wanted = next(value, before[setting]!)
    const unmutes = before.muted === 'true' && setting === 'volume'

    if (same(setting, before[setting]!, wanted) && before[setting] === wanted && !unmutes)
      return 'done'
    const entry: Kept = {
      setting,
      before,
      after: { [setting]: wanted, ...(unmutes && { muted: 'false' }) },
      at: now(),
    }

    kept = [...kept, entry].slice(-MAX_KEPT)
    try {
      await ask(setting, write(wanted))
      if (unmutes) await ask('muted', SETTINGS.muted.write('false'))
    } catch {
      return 'unconfirmed'
    }
    for (const [name, to] of Object.entries(entry.after) as [MacSetting, string][]) {
      const state = await shows(name, to)

      if (state === null) return 'unconfirmed'
      entry.after[name] = state
    }

    return 'done'
  }

  async function putBack(entry: Kept): Promise<SettingBack> {
    const names = Object.keys(entry.after) as MacSetting[]

    if (names.some(isSound)) await soundBack()
    try {
      for (const name of names) {
        const state = await look(name)

        // The person changed it meanwhile, and that is what they want.
        if (state === null || !same(name, state, entry.after[name]!)) return 'changed'
      }
      for (const name of names) await ask(name, SETTINGS[name].write(entry.before[name]!))
      for (const name of names)
        if ((await shows(name, entry.before[name]!)) === null) return 'unsure'

      return 'done'
    } catch {
      return 'unsure'
    }
  }

  return {
    change: (step: MacSettingStep): Promise<MacSettingResult> =>
      platform === 'darwin' ? inTurn(() => change(step)) : Promise.resolve('not_found'),
    /** Null when no setting was changed here lately, or something else was done `since`. */
    undo: (since: number): Promise<SettingBack | null> =>
      inTurn(async () => {
        const entry = kept.at(-1)

        if (!entry || entry.at < since || now() - entry.at > KEEP_MS) return null
        kept = kept.slice(0, -1)

        return putBack(entry)
      }),
    /** Forgets everything: the session is over. */
    clear() {
      kept = []
    },
  }
}

export type MacSettings = ReturnType<typeof createMacSettings>
