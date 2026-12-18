// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Standing agent access on this computer (MEP-393), kept on the computer
// itself: what an agent may do without asking each time. Off until the people
// managing the computer turn a kind on, here or from their phone. The Mac
// re-checks these switches before every tool call, so turning one off — or the
// emergency stop — takes effect even if the server still thinks it is on.
//
// Runtime imports stay free of Electron so this loads under plain `node --test`.

import { createHash, randomUUID } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

export type ComputerAccessKind = 'screen' | 'apps' | 'terminal'

export type ComputerAccess = Record<ComputerAccessKind, boolean>

type AccessRevocation = ComputerAccessKind | 'all'
type RevocationListener = (kind: AccessRevocation) => void
type StoredAccess = Partial<Record<ComputerAccessKind, unknown>> & {
  revocations?: Partial<Record<ComputerAccessKind, string>>
  /** The person paused computer use here (MEP-1077); only this computer resumes it. */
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

/** Standing access a computer that never chose keeps: everything off. */
export const DEFAULT_COMPUTER_ACCESS: ComputerAccess = {
  screen: false,
  apps: false,
  terminal: false,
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
  return storeComputerAccess(dataDir, value)
}

function storeComputerAccess(
  dataDir: string,
  value: unknown,
  notify = true,
  stopAll = false,
  pause?: boolean,
): ComputerAccess {
  const raw = (value ?? {}) as Partial<Record<ComputerAccessKind, unknown>>
  const current = accessFile(dataDir).settings
  const paused = pause ?? current?.paused === true
  const next = parseComputerAccess(current)
  const revocations = { ...current?.revocations }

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
      JSON.stringify({ ...next, revocations, ...(paused ? { paused: true } : {}) }),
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

/** Only the app on this computer resumes; nothing was revoked, so it re-announces itself. */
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
      // A phone or another computer may pause computer use here, never resume it (MEP-1077).
      if (body.paused === true) pauseComputerUse(dataDir)
      const next = writeComputerAccess(dataDir, body)

      changed?.()

      return Promise.resolve({ computerAccess: next })
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
  }
}
