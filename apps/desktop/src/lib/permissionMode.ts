// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type PermissionMode = 'auto' | 'bypass'

// The mode new conversations start in — follows the user's most recent pick in
// any composer. Nothing stored yet, or anything unreadable, means Auto Mode.
export const PERMISSION_MODE_KEY = 'nuphos.agentPermissionMode'

type ModeStorage = Pick<Storage, 'getItem' | 'setItem'>

export function readDefaultPermissionMode(storage: ModeStorage): PermissionMode {
  try {
    const stored = storage.getItem(PERMISSION_MODE_KEY)

    return stored === 'bypass' ? 'bypass' : 'auto'
  } catch {
    return 'auto'
  }
}

const written = new Set<() => void>()

/** Every open composer and Settings follow a pick made anywhere in this window. */
export function onDefaultPermissionModeWritten(listener: () => void): () => void {
  written.add(listener)

  return () => {
    written.delete(listener)
  }
}

export function writeDefaultPermissionMode(storage: ModeStorage, mode: PermissionMode): void {
  try {
    storage.setItem(PERMISSION_MODE_KEY, mode)
  } catch {
    // Best-effort; the in-memory choice still applies this session.
  }
  for (const listener of written) listener()
}
