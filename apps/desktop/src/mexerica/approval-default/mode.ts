// MEP-1411: the mode new conversations start in when the person never picked one. The pick
// itself stays where the composer keeps it (lib/permissionMode.ts), so a saved choice wins.
import {
  onDefaultPermissionModeWritten,
  PERMISSION_MODE_KEY,
  writeDefaultPermissionMode,
} from '../../lib/permissionMode.ts'

import type { PermissionMode } from '../../lib/permissionMode.ts'

type ModeStorage = Pick<Storage, 'getItem' | 'setItem'>

export const ACTION_APPROVAL_SECTION = 'bots.actionApproval'
export const APPROVAL_NOTICE_KEY = 'mexerica.approvalDefaultNotice'

/**
 * A saved pick wins. Nothing saved: automatic approval when the server checks destructive
 * commands and the notice is on record, asking first otherwise. A storage that cannot be read
 * asks first.
 */
export function resolveDefaultPermissionMode(
  storage: ModeStorage,
  guarded: boolean,
): PermissionMode {
  try {
    const stored = storage.getItem(PERMISSION_MODE_KEY)

    if (stored === null) return guarded && noticeRecorded(storage) ? 'bypass' : 'auto'

    return stored === 'bypass' ? 'bypass' : 'auto'
  } catch {
    return 'auto'
  }
}

/** Nothing saved turns into automatic approval only once the notice is on record, so a storage
 * that cannot keep the notice asks first. */
export function noticeRecorded(storage: ModeStorage): boolean {
  try {
    return storage.getItem(APPROVAL_NOTICE_KEY) !== null
  } catch {
    return false
  }
}

/** Once, for someone who never picked, on a server that checks destructive commands. */
export function takeApprovalNotice(storage: ModeStorage, guarded: boolean): boolean {
  if (!guarded) return false
  try {
    if (storage.getItem(PERMISSION_MODE_KEY) !== null) return false
    if (storage.getItem(APPROVAL_NOTICE_KEY) !== null) return false
    storage.setItem(APPROVAL_NOTICE_KEY, '1')

    return true
  } catch {
    return false
  }
}

/** Settings' pick: saved where the composer reads it; every open composer follows. */
export const saveDefaultPermissionMode = writeDefaultPermissionMode

/** Any pick, from Settings or from a composer. */
export const onDefaultPermissionModeSaved = onDefaultPermissionModeWritten
