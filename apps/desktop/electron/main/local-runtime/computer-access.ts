// Standing agent access on this computer (MEP-393), kept on the computer
// itself: what an agent may do without asking each time. Off until the people
// managing the computer turn a kind on, here or from their phone. The Mac
// re-checks these switches before every tool call, so turning one off — or the
// emergency stop — takes effect even if the server still thinks it is on.
//
// Runtime imports stay free of Electron so this loads under plain `node --test`.

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export type ComputerAccessKind = 'screen' | 'apps' | 'terminal'

export type ComputerAccess = Record<ComputerAccessKind, boolean>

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
  try {
    return parseComputerAccess(JSON.parse(readFileSync(computerAccessFile(dataDir), 'utf8')))
  } catch {
    return { ...DEFAULT_COMPUTER_ACCESS }
  }
}

export function writeComputerAccess(dataDir: string, value: unknown): ComputerAccess {
  const raw = (value ?? {}) as Partial<Record<ComputerAccessKind, unknown>>
  const current = readComputerAccess(dataDir)
  const next: ComputerAccess = {
    screen: typeof raw.screen === 'boolean' ? raw.screen : current.screen,
    apps: typeof raw.apps === 'boolean' ? raw.apps : current.apps,
    terminal: typeof raw.terminal === 'boolean' ? raw.terminal : current.terminal,
  }

  writeFileSync(computerAccessFile(dataDir), JSON.stringify(next))

  return next
}

/** Turns every kind off: what the emergency stop does. */
export function stopAllComputerAccess(dataDir: string): ComputerAccess {
  return writeComputerAccess(dataDir, { screen: false, apps: false, terminal: false })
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
    const body = (request ?? {}) as { method?: unknown } & Partial<ComputerAccess>

    if (body.method !== 'computerAccess')
      return handle?.(request) ?? Promise.reject(new Error('Instance management unavailable'))

    try {
      const next = writeComputerAccess(dataDir, body)

      changed?.()

      return Promise.resolve({ computerAccess: next })
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
  }
}
