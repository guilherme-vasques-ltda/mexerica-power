import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

export function StorageConsent({
  bot,
  purpose,
  decide,
}: {
  bot: string
  purpose: string
  decide: (allow: boolean) => void
}) {
  return (
    <Modal open title={t('Local databases')} onClose={() => decide(false)}>
      <div className="space-y-4 p-5">
        <p>
          {t(
            'Allow {bot} to read and save records on this computer across your private conversations?',
            { bot },
          )}
        </p>
        <p>
          {t('Purpose')}: {purpose}
        </p>
        <p className="text-secondary">
          {t('Only for this Bot and purpose. Signing out keeps the records on this device.')}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => decide(false)}>
            {t('Not now')}
          </Button>
          <Button onClick={() => decide(true)}>{t('Allow')}</Button>
        </div>
      </div>
    </Modal>
  )
}

function notifyFailure() {
  toast.error(t('Delete failed'), t('Try again'))
}

type Plan = { count: number; confirm: () => void | Promise<void> }

export function Cleanup({ preview, close }: { preview: () => Plan; close: () => void }) {
  const [plan, setPlan] = useState<Plan>()
  const [busy, setBusy] = useState(false)

  function review() {
    try {
      setPlan(preview())
    } catch {
      notifyFailure()
    }
  }
  async function confirm() {
    if (!plan || busy) return
    setBusy(true)
    try {
      await plan.confirm()
      close()
    } catch {
      setPlan(undefined)
      notifyFailure()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-3 px-5 py-3">
      {plan ? (
        <>
          <p className="mr-auto">
            {t('Delete all {count} records? This cannot be undone.', { count: plan.count })}
          </p>
          <Button variant="secondary" disabled={busy} onClick={() => setPlan(undefined)}>
            {t('Cancel')}
          </Button>
          <Button
            variant="destructive"
            disabled={busy || !plan.count}
            onClick={() => void confirm()}
          >
            {t('Delete')}
          </Button>
        </>
      ) : (
        <Button variant="secondary" onClick={review}>
          {t('Preview cleanup')}
        </Button>
      )}
    </div>
  )
}
