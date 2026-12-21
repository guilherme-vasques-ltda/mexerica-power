import { useCallback, useLayoutEffect, useMemo } from 'react'

import { parseAtlasError } from '../../api/errors'
import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { toast, toastManager } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'

import { privateFailureText } from './failure'
import { setIncognitoPanel } from './incognito-panel'

export function useIncognitoFailure(teamId: string, bot: string) {
  const userId = useCurrentUser()?.id
  const paneActive = useWorkspacePane()?.active ?? true
  const scope = useMemo(
    () => ({
      userId,
      teamId,
      bot,
      paneActive,
      active: false,
      toastId: undefined as string | undefined,
    }),
    [userId, teamId, bot, paneActive],
  )

  useLayoutEffect(() => {
    scope.active = scope.paneActive

    return () => {
      scope.active = false
      if (scope.toastId) toastManager.close(scope.toastId)
    }
  }, [scope])

  return useCallback(
    (err: unknown) => {
      if (!scope.active) return
      const { code } = parseAtlasError(err)
      let target: { section: string; label: string } | undefined

      if (code === 'private_no_vault_device')
        target = { section: 'account.vault', label: t('Open Vault settings') }
      if (code === 'private_no_host')
        target = { section: 'workspace.computers', label: t('Open Computers') }

      const previous = scope.toastId

      scope.toastId = toast.apiError(t('Incognito did not open'), err, {
        safeDescription: privateFailureText,
        action:
          scope.userId && target
            ? {
                label: target.label,
                onClick: () => {
                  if (scope.active) requestSettingsSection(target.section)
                },
              }
            : undefined,
      })
      if (previous && previous !== scope.toastId) toastManager.close(previous)
      setIncognitoPanel({ bot: null })
    },
    [scope],
  )
}
