// Once per project, before the first message that lets an Agent read the code (MEP-2716).
import { useState } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../../app/localStorage'
import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { t } from '../../../i18n'

export function useCodeNotice(projectId: string | undefined) {
  const key = `mexerica.project-code-notice.${projectId ?? ''}`
  const [waiting, setWaiting] = useState<(() => void) | null>(null)

  return {
    /** Runs `send` now, or after the person reads the notice. */
    before: (send: () => void) => {
      if (!projectId || readLocalStorage(key)) send()
      else setWaiting(() => send)
    },
    dialog: (
      <AppAlertDialog
        open={waiting !== null}
        icon={null}
        title={t('The answer may show parts of the code')}
        description={t(
          'The Agent reads the latest version kept in the history on this computer, even if it was not sent to GitHub. Everyone who sees the project reads the answer.',
        )}
        confirmLabel={t('Got it, send')}
        onClose={() => setWaiting(null)}
        onConfirm={() => {
          writeLocalStorage(key, '1')
          setWaiting(null)
          waiting?.()
        }}
      />
    ),
  }
}
