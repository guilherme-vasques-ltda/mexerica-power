// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { RefreshCw } from 'lucide-react'

import { MenuItem } from '../../components/ui/menu'
import { useUpdaterState } from '../../components/useReadyUpdate'
import { t } from '../../i18n'
import { hasComputer } from '../computer/here'

export function UpdateAccountMenuItem({ onOpen }: { onOpen: () => void }) {
  const state = useUpdaterState()

  if (!hasComputer()) return null

  return (
    <MenuItem
      icon={<RefreshCw aria-hidden className="size-3.5" />}
      onClick={onOpen}
      hint={
        state.kind === 'ready' ? (
          <>
            <span aria-hidden className="block size-2 rounded-full bg-action-primary" />
            <span className="sr-only">
              {t('Restart to update to {version}', { version: state.version })}
            </span>
          </>
        ) : undefined
      }
    >
      <span className="block text-start">{t('Check for updates')}</span>
    </MenuItem>
  )
}
