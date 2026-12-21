import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'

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
    () => ({ userId, teamId, bot, paneActive }),
    [userId, teamId, bot, paneActive],
  )
  const live = useRef<{ scope: typeof scope; toastId?: string } | null>(null)

  useLayoutEffect(() => {
    if (!scope.paneActive) return
    live.current = { scope }

    return () => {
      const toastId = live.current?.toastId

      live.current = null
      if (toastId) toastManager.close(toastId)
    }
  }, [scope])

  return useCallback(
    (err: unknown) => {
      if (live.current?.scope !== scope) return
      const { code } = parseAtlasError(err)
      let target: { section: string; label: string } | undefined

      if (code === 'private_no_vault_device')
        target = { section: 'account.vault', label: t('Open Vault settings') }
      if (code === 'private_no_host')
        target = { section: 'workspace.computers', label: t('Open Computers') }

      const previous = live.current.toastId

      const toastId = toast.apiError(t('Incognito did not open'), err, {
        safeDescription: privateFailureText,
        action:
          scope.userId && target
            ? {
                label: target.label,
                onClick: () => {
                  if (live.current?.scope === scope) requestSettingsSection(target.section)
                },
              }
            : undefined,
      })
      live.current = { scope, toastId }
      if (previous && previous !== toastId) toastManager.close(previous)
      setIncognitoPanel({ bot: null })
    },
    [scope],
  )
}
