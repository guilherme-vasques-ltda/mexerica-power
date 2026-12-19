// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the freer switches (MEP-1241) add their lines */
// Standing agent access on this computer (MEP-393), kept on the computer
// itself: what an agent may do without asking each time. Off until the people
// managing the computer turn a kind on, here or from their phone; a new install of
// the Desktop on the person's own computer starts with them on (MEP-1241). The Mac
// re-checks these switches before every tool call, so turning one off — or the
// emergency stop — takes effect even if the server still thinks it is on.
//
// Runtime imports stay free of Electron so this loads under plain `node --test`.

import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

import type { ComputerPreferences } from '../../../shared/mexerica/computer-use.ts'

export type ComputerAccessKind = 'screen' | 'apps' | 'terminal'

export type ComputerAccess = Record<ComputerAccessKind, boolean>

type AccessRevocation = ComputerAccessKind | 'all'
type RevocationListener = (kind: AccessRevocation) => void
export type { ComputerPreferences }

export const COMPUTER_PREFERENCE_KEYS: (keyof ComputerPreferences)[] = [
  'avoidBrowsers',
  'askEachApp',
  'phoneResume',
]

/** What a computer that never chose keeps, as before these switches: a team Box, the CLI. */
export const DEFAULT_COMPUTER_PREFERENCES: ComputerPreferences = {
  avoidBrowsers: true,
  askEachApp: true,
  phoneResume: false,
}

/** The freer mode the Desktop on the person's own computer starts with (MEP-1241). */
export const OWN_COMPUTER_PREFERENCES: ComputerPreferences = {
  avoidBrowsers: false,
  askEachApp: false,
  phoneResume: true,
}

type StoredAccess = Partial<Record<ComputerAccessKind, unknown>> &
  Partial<Record<keyof ComputerPreferences, unknown>> & {
    revocations?: Partial<Record<ComputerAccessKind, string>>
    /** The person paused computer use here (MEP-1077); resumed here or by the owner's phone. */
    paused?: unknown
  }
type AccessFile = { fingerprint: string; settings?: StoredAccess }

const monitors = new Map<
  string,
  {
    listeners: Set<RevocationListener>
    refresh: (notify?: boolean) => void
    close: () => void
  }
>()

function accessFile(dataDir: string): AccessFile {
  const file = computerAccessFile(dataDir)

  try {
    const stat = statSync(file, { bigint: true })
    const fingerprint = [stat.ino, stat.mtimeNs, stat.size].join(':')
    const settings = JSON.parse(readFileSync(file, 'utf8')) as unknown

    return settings && typeof settings === 'object' && !Array.isArray(settings)
      ? { fingerprint, settings: settings as StoredAccess }
      : { fingerprint }
  } catch {
    return { fingerprint: '' }
  }
}

export function onComputerAccessRevoked(dataDir: string, listener: RevocationListener) {
  const key = path.resolve(dataDir)
  let monitor = monitors.get(key)

  if (!monitor) {
    mkdirSync(key, { recursive: true, mode: 0o700 })
    let previous = accessFile(key)
    const refresh = (notify = true) => {
      const current = accessFile(key)
      const before = previous

      if (current.fingerprint === before.fingerprint) return
      previous = current
      if (!notify) return
      if (!current.settings) {
        revokeComputerAccess(key)

        return
      }
      const tokens = current.settings.revocations

      for (const kind of COMPUTER_ACCESS_KINDS) {
        // Old writers have no tokens. A false field in their external write is a revocation.
        const revoked = tokens?.[kind] && tokens[kind] !== before.settings?.revocations?.[kind]
        const disabled =
          current.settings[kind] === false && (!tokens || before.settings?.[kind] === true)

        if (revoked || disabled) revokeComputerAccess(key, kind)
      }
    }
    const watcher = watch(key, { persistent: false }, (_event, file) => {
      if (!file || file === path.basename(computerAccessFile(key))) refresh()
    })

    watcher.on('error', () => revokeComputerAccess(key))
    monitor = { listeners: new Set(), refresh, close: () => watcher.close() }
    monitors.set(key, monitor)
  }
  const subscribed = monitor

  subscribed.listeners.add(listener)
  // Reconcile changes between the initial read and fs.watch becoming active.
  subscribed.refresh()

  const unsubscribe = () => {
    subscribed.listeners.delete(listener)
    if (subscribed.listeners.size === 0 && monitors.get(key) === subscribed) {
      subscribed.close()
      monitors.delete(key)
    }
  }

  return Object.assign(unsubscribe, { refresh: () => subscribed.refresh() })
}

export function revokeComputerAccess(dataDir: string, kind: AccessRevocation = 'all'): void {
  for (const listener of monitors.get(path.resolve(dataDir))?.listeners ?? []) listener(kind)
}

export const COMPUTER_ACCESS_KINDS: ComputerAccessKind[] = ['screen', 'apps', 'terminal']

/** Standing access a computer that never chose keeps: everything off (a team Box, the CLI). */
export const DEFAULT_COMPUTER_ACCESS: ComputerAccess = {
  screen: false,
  apps: false,
  terminal: false,
}

/** What a new install of the Desktop on the person's own computer starts with (MEP-1241). */
export const OWN_COMPUTER_ACCESS: ComputerAccess = {
  screen: true,
  apps: true,
  terminal: true,
}

/**
 * The first switches of a computer that has none saved yet. Saved access switches, even an
 * unreadable file, are never touched: an existing install keeps what it had. A readable file
 * that predates the freer switches only gains those.
 */
export function seedComputerAccess(
  dataDir: string,
  access: ComputerAccess,
  preferences: ComputerPreferences = OWN_COMPUTER_PREFERENCES,
): boolean {
  const file = computerAccessFile(dataDir)

  if (existsSync(file)) {
    const saved = accessFile(dataDir).settings

    if (saved && COMPUTER_PREFERENCE_KEYS.every((key) => saved[key] === undefined))
      storeComputerAccess(dataDir, preferences)

    return false
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  try {
    writeFileSync(file, JSON.stringify({ ...access, ...preferences }), {
      mode: 0o600,
      flag: 'wx',
    })
  } catch {
    return false
  }

  return true
}

export function parseComputerPreferences(value: unknown): ComputerPreferences {
  const raw = (value ?? {}) as Partial<Record<keyof ComputerPreferences, unknown>>
  const pick = (key: keyof ComputerPreferences) =>
    typeof raw[key] === 'boolean' ? raw[key] : DEFAULT_COMPUTER_PREFERENCES[key]

  return {
    avoidBrowsers: pick('avoidBrowsers'),
    askEachApp: pick('askEachApp'),
    phoneResume: pick('phoneResume'),
  }
}

export function readComputerPreferences(dataDir: string): ComputerPreferences {
  return parseComputerPreferences(accessFile(dataDir).settings)
}

/** Whether Computer Use and keyboard input may reach a browser here. */
export function browsersAllowed(dataDir: string): boolean {
  return !readComputerPreferences(dataDir).avoidBrowsers
}

export function parseComputerAccess(value: unknown): ComputerAccess {
  const raw = (value ?? {}) as Partial<Record<ComputerAccessKind, unknown>>

  return {
    screen: raw.screen === true,
    apps: raw.apps === true,
    terminal: raw.terminal === true,
  }
}

/** Where this computer keeps the switches: its own data directory. */
export function computerAccessFile(dataDir: string): string {
  return path.join(dataDir, 'computer-access.json')
}

export function readComputerAccess(dataDir: string): ComputerAccess {
  return parseComputerAccess(accessFile(dataDir).settings)
}

export function writeComputerAccess(dataDir: string, value: unknown): ComputerAccess {
  const raw = (value ?? {}) as Partial<Record<ComputerAccessKind, unknown>>

  // Only the three switches: how free the owner's Bots are changes on this computer alone.
  return storeComputerAccess(
    dataDir,
    Object.fromEntries(COMPUTER_ACCESS_KINDS.map((kind) => [kind, raw[kind]])),
  )
}

/** The person at this computer changes how free their Bots are here; the server hears it. */
export function writeComputerPreferences(dataDir: string, value: unknown): ComputerPreferences {
  const raw = (value ?? {}) as Partial<Record<keyof ComputerPreferences, unknown>>

  storeComputerAccess(
    dataDir,
    Object.fromEntries(COMPUTER_PREFERENCE_KEYS.map((key) => [key, raw[key]])),
  )
  announcers.get(path.resolve(dataDir))?.()

  return readComputerPreferences(dataDir)
}

function storeComputerAccess(
  dataDir: string,
  value: unknown,
  notify = true,
  stopAll = false,
  pause?: boolean,
): ComputerAccess {
  const raw = (value ?? {}) as Partial<Record<ComputerAccessKind, unknown>> &
    Partial<Record<keyof ComputerPreferences, unknown>>
  const current = accessFile(dataDir).settings
  const paused = pause ?? current?.paused === true
  const next = parseComputerAccess(current)
  const revocations = { ...current?.revocations }
  const preferences = Object.fromEntries(
    COMPUTER_PREFERENCE_KEYS.flatMap((key) => {
      const value = typeof raw[key] === 'boolean' ? raw[key] : current?.[key]

      return typeof value === 'boolean' ? [[key, value]] : []
    }),
  )

  for (const kind of COMPUTER_ACCESS_KINDS) {
    const setting = raw[kind]

    if (typeof setting === 'boolean') next[kind] = setting
    if (setting === false || stopAll) revocations[kind] = randomUUID()
  }
  const file = computerAccessFile(dataDir)
  const staging = `${file}.${randomUUID()}.tmp`

  try {
    writeFileSync(
      staging,
      JSON.stringify({ ...next, ...preferences, revocations, ...(paused ? { paused: true } : {}) }),
      { mode: 0o600 },
    )
    renameSync(staging, file)
  } finally {
    rmSync(staging, { force: true })
  }
  monitors.get(path.resolve(dataDir))?.refresh(notify)

  return next
}

/**
 * The cut mark of each kind: it changes whenever a person stops it (a switch turned off, the
 * emergency stop, the phone taking the screen), so a call stamped with an older mark never runs.
 * Only a digest leaves the computer.
 */
export function computerStopMarks(dataDir: string): Record<ComputerAccessKind, string> {
  const tokens = accessFile(dataDir).settings?.revocations
  const mark = (token: unknown) =>
    typeof token === 'string' && token
      ? createHash('sha256').update(token).digest('base64url').slice(0, 22)
      : 'none'

  return {
    screen: mark(tokens?.screen),
    apps: mark(tokens?.apps),
    terminal: mark(tokens?.terminal),
  }
}

const announcers = new Map<string, () => void>()

/**
 * Re-announces the status after a person's stop, once its new cut marks are written, so the
 * server stamps the next calls with them. The latest tunnel's `changed` wins.
 */
export function announceStopMarks(dataDir: string, changed: () => void): void {
  const key = path.resolve(dataDir)

  if (!announcers.has(key))
    onComputerAccessRevoked(key, () => setImmediate(() => announcers.get(key)?.()))
  announcers.set(key, changed)
}

/** A person's stop that leaves the switches as they are: every kind gets a new cut mark. */
export function markComputerStop(dataDir: string): void {
  storeComputerAccess(dataDir, {}, false, true)
}

/** Whether the person paused computer use here: no agent uses the screen, apps or terminal. */
export function computerUsePaused(dataDir: string): boolean {
  return accessFile(dataDir).settings?.paused === true
}

/** The person's Stop: paused until they resume here, every call sent before is cut, in-flight ones end. */
export function pauseComputerUse(dataDir: string): void {
  storeComputerAccess(dataDir, {}, false, true, true)
  revokeComputerAccess(dataDir)
}

/** The app on this computer resumes, or the owner's phone when allowed; it re-announces itself. */
export function resumeComputerUse(dataDir: string): void {
  storeComputerAccess(dataDir, {}, false, false, false)
  const announce = announcers.get(path.resolve(dataDir))

  if (announce) setImmediate(announce)
}

/** A person took the screen from their phone: every call sent before is cut, and in-flight ones end. */
export function humanTookScreen(dataDir: string): void {
  markComputerStop(dataDir)
  revokeComputerAccess(dataDir)
}

/** Turns every kind off: what the emergency stop does. */
export function stopAllComputerAccess(dataDir: string): ComputerAccess {
  revokeComputerAccess(dataDir)

  return storeComputerAccess(dataDir, { screen: false, apps: false, terminal: false }, false)
}

/**
 * Whether a call may run on this Mac right now: the kind must be switched on
 * here, and no person may be holding the screen from their phone.
 */
export function computerAccessAllows(
  access: ComputerAccess,
  kind: ComputerAccessKind,
  humanHoldsScreen: boolean,
  /** The owner said yes on the chat card for this call's conversation. */
  approvedInChat = false,
): boolean {
  return (access[kind] || approvedInChat) && !humanHoldsScreen
}

/**
 * The instances request that changes the switches (`method: 'computerAccess'`
 * from this computer's card, Desktop or phone); every other request goes to
 * `handle`. `changed` re-announces the status.
 */
export function withComputerAccessRequest(
  handle: ((request: unknown) => Promise<unknown>) | undefined,
  dataDir: string,
  changed?: () => void,
): (request: unknown) => Promise<unknown> {
  return (request) => {
    const body = (request ?? {}) as { method?: unknown; paused?: unknown } & Partial<ComputerAccess>

    if (body.method !== 'computerAccess')
      return handle?.(request) ?? Promise.reject(new Error('Instance management unavailable'))

    try {
      // A phone or another computer may pause computer use here (MEP-1077). Resuming from there
      // needs this computer's own switch on; the server lets only the owner send it (MEP-1241).
      // How free the Bots are is not changed from there: only here (writeComputerPreferences).
      if (body.paused === true) pauseComputerUse(dataDir)
      const next = writeComputerAccess(dataDir, body)
      const preferences = readComputerPreferences(dataDir)

      if (body.paused === false && preferences.phoneResume && computerUsePaused(dataDir))
        resumeComputerUse(dataDir)
      changed?.()

      return Promise.resolve({
        computerAccess: next,
        computerPreferences: preferences,
        computerPaused: computerUsePaused(dataDir),
      })
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
  }
}
