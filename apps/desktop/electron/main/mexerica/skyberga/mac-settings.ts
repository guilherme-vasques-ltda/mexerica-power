// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 305] -- The list, its scripts and what puts one back are read together. */
// A few simple settings of this Mac. Each one runs a fixed script of macOS, with no window of System
// Settings, counts as done only once it is read back, and can be put back with "undo".
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export type MacSettingStep = { action: 'mac_setting'; setting: MacSetting; value: string }
export type MacSettingResult =
  | 'done'
  /** Done, on a Mac that goes between light and dark by itself. */
  | 'done_for_now'
  | 'not_found'
  /** macOS asks the person whether Mexerica may do it. Nothing changed. */
  | 'macos_asks'
  | 'protected_app'
  /** The person paused or stopped before it changed. */
  | 'live_paused'
  | 'unconfirmed'
  | 'failed'
export type SettingBack = 'done' | 'changed' | 'unsure' | 'paused'

export type VolumeAction = 'up' | 'down' | 'mute' | 'unmute'

/** About two presses of the volume key. */
const STEP = 12
/** macOS moves the sound in steps of its own. */
const CLOSE = 2
const KEEP_MS = 10 * 60_000
const MAX_KEPT = 20
const SOUND_MS = 3000
/** The first time, macOS asks the person and answers nothing until they do. */
const ASKS_MS = 10_000
const LOOKS_MS = [0, 150, 400, 1000]

type Command = readonly [file: string, ...args: string[]]
const script = (line: string): Command => ['/usr/bin/osascript', '-e', line]
/** Reading a preference needs no permission, so macOS only asks when there is something to change. */
const preference = (domain: string, key: string): Command => [
  '/usr/bin/defaults',
  'read',
  domain,
  key,
]
const AUTOMATIC = preference('-g', 'AppleInterfaceStyleSwitchesAutomatically')

const system = (statement: string) =>
  script(`tell application id "com.apple.systemevents" to ${statement}`)
const isOnOff = (value: string) => value === 'on' || value === 'off'
const onOff = { fits: isOnOff, next: (value: string) => String(value === 'on') }
const isLevel = (value: string) => /^(?:\d{1,2}|100)$/u.test(value)

/** `write` only takes what `next` gives, or what `read` gave and `holds` accepts. */
const SETTINGS = {
  dark_mode: {
    ...onOff,
    write: (to: string) => system(`set dark mode of appearance preferences to ${to}`),
    read: preference('-g', 'AppleInterfaceStyle'),
    state: (shown: string) => String(shown === 'Dark'),
  },
  dock_hidden: {
    ...onOff,
    write: (to: string) => system(`set autohide of dock preferences to ${to}`),
    read: preference('com.apple.dock', 'autohide'),
    state: (shown: string) => String(shown === '1'),
  },
  muted: {
    ...onOff,
    write: (to: string) => script(`set volume output muted ${to}`),
    read: script('output muted of (get volume settings)'),
    state: (shown: string) => shown,
  },
  volume: {
    fits: (value: string) => value === 'up' || value === 'down' || isLevel(value),
    next: (value: string, now: string) =>
      value === 'up' || value === 'down'
        ? String(Math.min(100, Math.max(0, Number(now) + (value === 'up' ? STEP : -STEP))))
        : String(Number(value)),
    write: (to: string) => script(`set volume output volume ${to}`),
    read: script('output volume of (get volume settings)'),
    state: (shown: string) => shown,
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

/** A preference never set is empty: macOS then uses its own default, which is light and a Dock in sight. */
const execute = ([file, ...args]: Command, timeout: number, signal?: AbortSignal) =>
  promisify(execFile)(file, args, { timeout, signal }).then(
    ({ stdout }) => stdout.trim(),
    (error: { stderr?: string }) => {
      if (/ does not exist\s*$/u.test(error.stderr ?? '')) return ''
      throw error
    },
  )

/** macOS refused it, or still waits for the person to answer. Null for any other failure. */
function heldBy(error: unknown) {
  const { stderr, killed } = error as { stderr?: string; killed?: boolean }

  if (/-174[34]\b/u.test(stderr ?? '')) return 'protected_app'

  return killed || /-1712\b/u.test(stderr ?? '') ? 'macos_asks' : null
}

type State = Partial<Record<MacSetting, string>>
type Kept = { setting: MacSetting; before: State; after: State; at: number }

export function createMacSettings({
  run = execute,
  platform = process.platform,
  soundBack = async () => {},
  now = () => performance.now(),
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}: {
  run?: (command: Command, timeout: number, signal?: AbortSignal) => Promise<string>
  platform?: NodeJS.Platform
  /** Settles once the sound lowered while the person talked is back. */
  soundBack?: () => Promise<void>
  now?: () => number
  wait?: (ms: number) => Promise<void>
} = {}) {
  let kept: Kept[] = []
  let busy: Promise<unknown> = Promise.resolve()

  /** Only what changes something ends with the session: reading after it still tells the truth. */
  async function put(setting: MacSetting, to: string, signal: AbortSignal) {
    signal.throwIfAborted()
    await run(SETTINGS[setting].write(to), isSound(setting) ? SOUND_MS : ASKS_MS, signal)
  }

  /** What it is now. Null for an output with no volume of its own, such as some monitors. */
  async function look(setting: MacSetting) {
    const { read, state: stateOf } = SETTINGS[setting]
    const state = stateOf(await run(read, SOUND_MS))

    return holds(setting, state) ? state : null
  }

  const automatic = () =>
    run(AUTOMATIC, SOUND_MS).then(
      (state) => state === '1',
      () => false,
    )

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

  async function change(
    { setting, value }: MacSettingStep,
    signal: AbortSignal,
  ): Promise<MacSettingResult> {
    if (isSound(setting)) await soundBack()
    const before: State = {}

    try {
      const state = await look(setting)

      if (state === null) return 'not_found'
      before[setting] = state
      // A new volume is there to be heard, also when the sound was off.
      if (setting === 'volume') before.muted = (await look('muted')) ?? undefined
    } catch {
      return 'failed'
    }
    const done = setting === 'dark_mode' && (await automatic()) ? 'done_for_now' : 'done'
    const wanted = SETTINGS[setting].next(value, before[setting]!)
    const unmutes = before.muted === 'true' && setting === 'volume'

    if (before[setting] === wanted && !unmutes) return done
    const entry: Kept = {
      setting,
      before,
      after: { [setting]: wanted, ...(unmutes && { muted: 'false' }) },
      at: now(),
    }

    kept = [...kept, entry].slice(-MAX_KEPT)
    try {
      await put(setting, wanted, signal)
      if (unmutes) await put('muted', 'false', signal)
    } catch (error) {
      const asked = isSound(setting) ? null : heldBy(error)
      const held = signal.aborted ? 'live_paused' : asked

      if (!held) return 'unconfirmed'
      if ((await shows(setting, wanted)) === null) {
        kept = kept.filter((one) => one !== entry)

        return held
      }
    }
    for (const [name, to] of Object.entries(entry.after) as [MacSetting, string][]) {
      const state = await shows(name, to)

      if (state === null) return 'unconfirmed'
      entry.after[name] = state
    }

    return done
  }

  async function putBack(entry: Kept, signal: AbortSignal): Promise<SettingBack> {
    const names = Object.keys(entry.after) as MacSetting[]

    if (names.some(isSound)) await soundBack()
    try {
      for (const name of names) {
        const state = await look(name)

        // The person changed it meanwhile, and that is what they want.
        if (state === null || !same(name, state, entry.after[name]!)) return 'changed'
      }
      if (signal.aborted) return 'paused'
      for (const name of names) await put(name, entry.before[name]!, signal)
      for (const name of names)
        if ((await shows(name, entry.before[name]!)) === null) return 'unsure'

      return 'done'
    } catch {
      return 'unsure'
    }
  }

  return {
    /** `signal` ends when the person pauses or stops. Null when they already did. */
    async change(
      this: void,
      step: MacSettingStep,
      signal: AbortSignal | null,
    ): Promise<MacSettingResult> {
      if (platform !== 'darwin') return 'not_found'

      return signal ? inTurn(() => change(step, signal)) : 'live_paused'
    },
    /** Null when no setting was changed here lately, or something else was done `since`. */
    undo: (since: number, signal: AbortSignal | null): Promise<SettingBack | null> =>
      inTurn(async () => {
        const entry = kept.at(-1)

        if (!entry || entry.at < since || now() - entry.at > KEEP_MS) return null
        const back = signal ? await putBack(entry, signal) : 'paused'

        if (back !== 'paused') kept = kept.filter((one) => one !== entry)

        return back
      }),
    /** Forgets everything: the session is over. */
    clear() {
      kept = []
    },
  }
}

export type MacSettings = ReturnType<typeof createMacSettings>
