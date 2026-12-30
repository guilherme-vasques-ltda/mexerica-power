import { useEffect } from 'react'

import { accountLeft, showsUser } from '../../app/accountStorage'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { leftDrafts } from './leftDrafts'

const said = new Set<string>()

/** Closing says once which documents are not saved. Trying again closes: the person may no longer
 * be able to open one of them, and that must not hold the app open for good. */
export function useLeftDraftsWarning() {
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (accountLeft()) return
      const left = leftDrafts().filter((item) => showsUser(item.userId) && !said.has(item.entry))

      if (!left.length) return
      event.preventDefault()
      for (const { entry } of left) said.add(entry)
      toast.info(
        t('Unsaved changes'),
        [
          ...left.map((item) => item.title.trim()).filter(Boolean),
          t('Save or discard the pending changes, then try again.'),
        ].join(' · '),
      )
    }

    window.addEventListener('beforeunload', warn)

    return () => window.removeEventListener('beforeunload', warn)
  }, [])
}
