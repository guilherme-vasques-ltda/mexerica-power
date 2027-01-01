// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CloudOff, LogIn } from 'lucide-react'
import { useId, useSyncExternalStore } from 'react'

import { pageAccess } from '../../../../shared/mexerica/page-access'
import { t } from '../../../i18n'
import { ComposerNotice } from '../../../mexerica/composer-notice/ComposerNotice'
import { ComputerWaitOfferCard } from '../../../mexerica/computer-wait/ComputerWaitOfferCard'
import { Button } from '../../ui/button'

import { selectedAgentReachability } from './runtimeControlSignOut'

import type { RuntimeControl } from './RuntimeSelector'
import type { useComposerActions } from './useComposerActions'
import type { OfflineComposer as KeptComposer } from './useOfflineOutbox'
import type { OfferedSendActions } from '../../../mexerica/computer-wait/ComputerWaitOfferCard'

export type OfflineComposer = KeptComposer & {
  /** Mexerica (MEP-796): the server can hold a send for an offline computer here. */
  computerWait?: boolean
  /** A send the server refused because its computer is offline, offering to hold it. */
  offered?: OfferedSendActions
}

/**
 * What the composer says when a message cannot go now. With this device offline (MEP-725) it says
 * so, as a reply on its way stops growing too, and offers nothing: Send itself keeps the message
 * where the device can. This device online but the agent's computer offline (MEP-796): only when
 * the person asks, the server holds it up to 24 hours and sends it when the computer comes back.
 * The two never merge: one is not consent to the other.
 */
export function OfflineComposeActions({
  outbox,
  control,
  actions,
  waitBlocked,
  isEmpty = false,
  filePaths = [],
  hasPendingPaste = false,
}: {
  outbox: OfflineComposer | undefined
  control: RuntimeControl | undefined
  waitBlocked: boolean
  isEmpty?: boolean
  filePaths?: readonly string[]
  /** A pasted file still being read, or that failed: treated as an attached file. */
  hasPendingPaste?: boolean
  actions: Pick<ReturnType<typeof useComposerActions>, 'submit'>
}) {
  const accessEnded = useSyncExternalStore(pageAccess.subscribe, pageAccess.ended, pageAccess.ended)

  if (outbox?.isOffline)
    return (
      <ComposerNotice icon={CloudOff} tone="warning" title={t('No connection.')} announce="status">
        {t('You are seeing what was already loaded.')}
      </ComposerNotice>
    )
  if (accessEnded)
    return (
      <ComposerNotice
        icon={LogIn}
        tone="warning"
        title={t('Sign in again to continue')}
        announce="status"
        actions={
          <Button size="sm" variant="secondary" onClick={() => location.reload()}>
            {t('Sign in again')}
          </Button>
        }
      >
        {t('What you send now stays in this browser and goes out after you sign in.')}
      </ComposerNotice>
    )
  if (outbox?.offered) return <ComputerWaitOfferCard {...outbox.offered} />
  const hasFiles = filePaths.length > 0 || hasPendingPaste

  if (isEmpty && !hasFiles) return null
  if (waitBlocked || !outbox?.computerWait || selectedAgentReachability(control) !== 'offline')
    return null

  return <ComputerWaitOffer submit={() => actions.submit('computerWait')} />
}

function ComputerWaitOffer({ submit }: { submit: () => void }) {
  const titleId = useId()

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className="mb-2 flex items-start gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-3 py-2"
    >
      <CloudOff aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={2} />
      <div className="min-w-0 flex-1">
        <div id={titleId} className="text-[12.5px] font-medium text-main">
          {t('Computer offline')}
        </div>
        <div className="text-[12px] text-secondary">
          {t(
            'The computer this Bot runs on is offline. You can wait up to 24 hours: the message is sent automatically when it comes back online.',
          )}
        </div>
      </div>
      <Button size="sm" variant="secondary" className="shrink-0" onClick={submit}>
        {t('Send and wait for the computer to come back online')}
      </Button>
    </div>
  )
}
