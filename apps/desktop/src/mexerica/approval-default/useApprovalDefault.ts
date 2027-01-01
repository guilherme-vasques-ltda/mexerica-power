import { queryOptions, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { requestSettingsSection } from '../settings-link/openSettings'

import { onCatastropheGuardRevalidated } from './confirm'
import {
  ACTION_APPROVAL_SECTION,
  onDefaultPermissionModeSaved,
  resolveDefaultPermissionMode,
  takeApprovalNotice,
} from './mode'

import type { PermissionMode } from '../../lib/permissionMode'

const CAPABILITIES_MS = 5 * 60 * 1000

export function catastropheGuardQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ['user', userId, 'mexerica-catastrophe-guard'] as const,
    queryFn: () => window.api.mexericaCatastropheGuard(),
    staleTime: CAPABILITIES_MS,
    retry: false,
    enabled: Boolean(userId),
  })
}

/** Whether the signed-in server checks destructive commands; false until it says so. */
export function useCatastropheGuard(): boolean {
  const user = useCurrentUser()

  return useQuery(catastropheGuardQuery(user?.id), queryClient).data === true
}

let noticeShown = false

/** The composer's default follows the server's answer and every pick, and the one-time notice shows. */
export function useApprovalDefault(apply: (mode: PermissionMode) => void): void {
  const user = useCurrentUser()
  const guarded = useCatastropheGuard()

  useEffect(
    () =>
      onCatastropheGuardRevalidated((answer) =>
        queryClient.setQueryData(catastropheGuardQuery(user?.id).queryKey, answer),
      ),
    [user?.id],
  )

  useEffect(() => {
    const sync = () => apply(resolveDefaultPermissionMode(localStorage, guarded))

    if (!noticeShown && takeApprovalNotice(localStorage, guarded)) {
      noticeShown = true
      toast.info(
        t('Actions are now approved automatically'),
        t('Dangerous commands still ask for confirmation. You can change this in Settings.'),
        {
          action: {
            label: t('Open Settings'),
            onClick: () => requestSettingsSection(ACTION_APPROVAL_SECTION),
          },
          timeoutMs: 0,
          // A narrow page keeps it off the conversation (web/web.css).
          kind: 'approval-default',
        },
      )
    }
    sync()

    return onDefaultPermissionModeSaved(sync)
  }, [apply, guarded])
}
