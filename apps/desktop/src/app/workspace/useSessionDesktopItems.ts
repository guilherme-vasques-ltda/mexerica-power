// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Monitor } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { api } from '../../api'
import { t } from '../../i18n/index.ts'
import { canOpenSessionDesktop, subscribeSessionDesktops } from '../../lib/sessionDesktops'
import { hasComputer } from '../../mexerica/computer/here.ts'
import { showDesktopOpenError } from '../../mexerica/desktop-permission-toast'

import { openSessionDesktop } from './openSessionDesktop'

import type { Item } from '../../components/sidebar/types'

/** "Desktop" in the dock's New Tab: its Box's one desktop, shared by every conversation there. */
export function useSessionDesktopItems(teamId: string, sessionId?: string | null): Item[] {
  const canOpen = useSyncExternalStore(subscribeSessionDesktops, () =>
    canOpenSessionDesktop(sessionId),
  )

  // The browser has no desktop stream.
  if (!sessionId || !canOpen || !hasComputer()) return []

  return [
    {
      key: 'team.desktop.session',
      label: t('Desktop'),
      icon: Monitor,
      enabled: true,
      onActivate: () => {
        void openSessionDesktop(teamId, sessionId, api.openSessionDesktop).catch(
          showDesktopOpenError,
        )
      },
    },
  ]
}
