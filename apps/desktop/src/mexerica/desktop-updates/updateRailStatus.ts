import { ArrowDownToLine, CircleAlert, CircleArrowDown } from 'lucide-react'

import { t } from '../../i18n'
import { updateProgress } from '../../views/settings/updateProgress'

import type { UpdaterState } from '../../types'

export function updateRailStatus(state: UpdaterState) {
  switch (state.kind) {
    case 'available':
      return { label: t('Update available'), Icon: ArrowDownToLine }
    case 'downloading': {
      const progress = updateProgress(state)
      const label = t('Downloading Nuphos {version}…', { version: state.version })

      return {
        label: progress ? `${label} ${String(progress.percent)}%` : label,
        Icon: ArrowDownToLine,
      }
    }
    case 'ready':
      if (!state.installerUrl)
        return {
          label: t('Update ready — version {version}', { version: state.version }),
          Icon: CircleArrowDown,
          ready: true,
        }

      return { label: t('Update failed'), Icon: CircleAlert, error: true }
    case 'withdrawn':
      return {
        label: t('Update {version} was withdrawn', { version: state.version }),
        Icon: CircleAlert,
        error: true,
      }
    case 'error':
      return { label: t('Update failed'), Icon: CircleAlert, error: true }
    case 'idle':
    case 'checking':
    case 'up-to-date':
      return null
  }
}
