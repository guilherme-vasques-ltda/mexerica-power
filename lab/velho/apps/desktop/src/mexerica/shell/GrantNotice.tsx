// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ShieldAlert } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { AppAlertDialog } from '../../components/ui/alert-dialog'

import { railText } from '../skyberga/rail-copy.ts'
import {
  NOTICE_PERMISSION,
  NOTICE_TEXT,
  SCREEN_SEEN_KEY,
  railNotice,
} from '../skyberga/rail-toggle.ts'

import type { MacGrants, RailNotice } from '../skyberga/rail-toggle.ts'

export type Grants = {
  read: () => Promise<MacGrants>
  ask: (permission: 'screen' | 'accessibility') => Promise<void>
}

const macGrants: Grants = {
  read: async () => api.appMacPermissions(),
  ask: (permission) => api.appAskMacPermission(permission),
}

function screenSeen(grants: MacGrants): boolean {
  try {
    if (grants?.screen) localStorage.setItem(SCREEN_SEEN_KEY, '1')

    return localStorage.getItem(SCREEN_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

/** Checks the macOS grants Skyberga needs and, when one is missing, says which and opens it. The
 * check resolves to whether it had something to say. */
export function useGrantNotice(grants: Grants = macGrants) {
  const [notice, setNotice] = useState<RailNotice | null>(null)

  return {
    check: async () => {
      const read = await grants.read().catch(() => null)
      const next = railNotice(read, screenSeen(read))

      setNotice(next)

      return next !== null
    },
    dialog: (
      <AppAlertDialog
        open={notice !== null}
        title={railText('Skyberga needs a permission on this Mac')}
        description={notice ? railText(NOTICE_TEXT[notice]) : ''}
        icon={<ShieldAlert className="h-4 w-4" strokeWidth={2} />}
        confirmLabel={railText('Open System Settings')}
        cancelLabel={railText('Not now')}
        onConfirm={() => (notice ? grants.ask(NOTICE_PERMISSION[notice]) : undefined)}
        onClose={() => setNotice(null)}
      />
    ),
  }
}
