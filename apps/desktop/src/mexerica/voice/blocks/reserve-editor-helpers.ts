import { useRef, useState } from 'react'

import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'

import type { ReserveArea, ReserveChange } from '../../../../shared/mexerica/voice/voice-reserve'

export const reserveError = (error: unknown) =>
  toast.apiError(t('Could not change the reserve service'), error, {
    fallback: t('Review the current settings and try again.'),
    safeDescription: () => t('Review the current settings and try again.'),
  })

export function reserveNotice(area: ReserveArea, primary: string, secondary: string) {
  return area === 'readAloud'
    ? t(
        'If Mexerica temporarily cannot find {primary} and has not sent anything yet, {secondary} may receive the reply text. It may keep the text and charge your key.',
        { primary, secondary },
      )
    : t(
        'If Mexerica temporarily cannot find {primary} and has not sent anything yet, {secondary} may receive your microphone recording and any word hints sent with it. It may keep this content and charge your key.',
        { primary, secondary },
      )
}

export function useReserveSubmit<A extends ReserveArea>(
  save: (value: ReserveChange<A>['value']) => Promise<void>,
) {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const submit = (value: ReserveChange<A>['value']) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    void save(value)
      .catch(reserveError)
      .finally(() => {
        lock.current = false
        setBusy(false)
      })
  }

  return { busy, submit }
}
