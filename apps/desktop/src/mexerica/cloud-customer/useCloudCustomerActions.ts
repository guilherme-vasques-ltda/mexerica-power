import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { parseAtlasError } from '../../api/errors'
import { t } from '../../i18n'
import {
  cloudCustomerKeys,
  cloudReservationAttempt,
  cloudResumeAttempt,
  reviewAndReserveCloudOffer,
  reviewAndResumeCloudOffer,
} from './cloud-customer'

import type {
  CloudCustomerOffer,
  CloudCustomerSelection,
} from '../../../shared/mexerica/cloud-customer.ts'
import type {
  CloudCustomerTransport,
  CloudReservationAttempt,
  CloudResumeAttempt,
} from './cloud-customer'

export function useCloudCustomerActions({
  teamId,
  transport,
  selection,
  offer,
  canConfirm,
  serverNotify,
  resumeOffer,
  openExternal,
}: {
  teamId: string
  transport: CloudCustomerTransport
  selection: CloudCustomerSelection
  offer?: CloudCustomerOffer
  canConfirm: boolean
  serverNotify: boolean
  resumeOffer?: CloudCustomerOffer
  openExternal: (url: string) => Promise<void>
}) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [notifyOverride, setNotifyOverride] = useState<boolean | undefined>()
  const [notice, setNotice] = useState<'quote_changed' | 'seats_below_members' | null>(null)
  const [supportNeeded, setSupportNeeded] = useState(false)
  const reserveAttempt = useRef<CloudReservationAttempt | null>(null)
  const resumeAttempt = useRef<CloudResumeAttempt | null>(null)
  /** Two clicks in a row come before the button is drawn as off. */
  const paying = useRef(false)
  const notificationActive = notifyOverride ?? serverNotify

  /** Also reads the offers again, which live under the same key. A failed read shows its own retry. */
  const refresh = () => queryClient.invalidateQueries({ queryKey: cloudCustomerKeys.read(teamId) })

  const openPayment = (url: string) => {
    void openExternal(url).catch((error: unknown) =>
      toast.apiError(t('Could not open in browser'), error, {
        fallback: t('Check your connection and try again.'),
      }),
    )
  }

  const buy = async () => {
    if (!offer || !canConfirm || paying.current) return
    paying.current = true
    setBusy(true)
    setNotice(null)
    const attempt = cloudReservationAttempt(reserveAttempt.current, selection, offer, () =>
      globalThis.crypto.randomUUID(),
    )

    reserveAttempt.current = attempt
    try {
      const result = await reviewAndReserveCloudOffer(
        transport,
        teamId,
        selection,
        offer,
        attempt.key,
      )

      queryClient.setQueryData(cloudCustomerKeys.offer(teamId, selection), result.answer)
      queryClient.setQueryData(cloudCustomerKeys.read(teamId), result.answer)
      if (result.kind === 'changed') {
        reserveAttempt.current = null
        if (result.answer.kind === 'offer' && !result.answer.purchase) setNotice('quote_changed')
      } else {
        reserveAttempt.current = null
        await refresh()
        if (result.result.purchase.paymentUrl) openPayment(result.result.purchase.paymentUrl)
      }
    } catch (error) {
      const code = parseAtlasError(error).code

      if (code === 'quote_changed' || code === 'offer_unavailable') {
        reserveAttempt.current = null
        await refresh()
        setNotice(code === 'quote_changed' ? 'quote_changed' : null)
      } else if (code === 'seats_below_members') setNotice('seats_below_members')
      else {
        toast.apiError(t('Something went wrong'), error, {
          fallback: t('Check your connection and try again.'),
        })
        await refresh()
      }
    } finally {
      paying.current = false
      setBusy(false)
    }
  }

  const toggleNotification = async () => {
    setBusy(true)
    try {
      const result = notificationActive
        ? await transport.removeNotification(teamId)
        : await transport.notifyMe(teamId)

      setNotifyOverride(result.subscribed)
      await refresh()
    } catch (error) {
      toast.apiError(t('Could not save'), error, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      setBusy(false)
    }
  }

  const resume = async () => {
    if (!resumeOffer || paying.current) return
    paying.current = true
    setBusy(true)
    setNotice(null)
    const attempt = cloudResumeAttempt(resumeAttempt.current, resumeOffer, () =>
      globalThis.crypto.randomUUID(),
    )

    resumeAttempt.current = attempt
    try {
      const result = await reviewAndResumeCloudOffer(transport, teamId, resumeOffer, attempt.key)

      queryClient.setQueryData(cloudCustomerKeys.read(teamId), result.answer)
      if (result.kind === 'changed') {
        resumeAttempt.current = null
        if (result.answer.kind !== 'hidden' && result.answer.resumeOffer) setNotice('quote_changed')
      } else {
        resumeAttempt.current = null
        await refresh()
        if (result.result.purchase.paymentUrl) openPayment(result.result.purchase.paymentUrl)
      }
    } catch (error) {
      const code = parseAtlasError(error).code

      if (code === 'quote_changed') {
        resumeAttempt.current = null
        await refresh()
        setNotice('quote_changed')
      } else if (
        code === 'offer_unavailable' ||
        code === 'resume_closed' ||
        code === 'attempt_expired' ||
        code === 'attempt_conflict'
      ) {
        resumeAttempt.current = null
        await refresh()
      } else if (code === 'resume_in_progress' || code === 'payment_confirming') {
        toast.error(
          code === 'resume_in_progress' ? t('Awaiting payment') : t('Confirming payment'),
          t('Try again in a moment.'),
        )
        await refresh()
      } else if (code === 'needs_support') {
        setSupportNeeded(true)
        await refresh()
      } else
        toast.apiError(t('Could not open in browser'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      paying.current = false
      setBusy(false)
    }
  }

  return {
    busy,
    notice,
    notificationActive,
    supportNeeded,
    buy,
    resume,
    openPayment,
    toggleNotification,
  }
}
