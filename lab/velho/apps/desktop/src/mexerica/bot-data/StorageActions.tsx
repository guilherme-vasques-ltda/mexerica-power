import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

function notifyFailure() {
  toast.error(t('Delete failed'), t('Try again'))
}

export type CleanupPlan = { count: number; confirm: () => Promise<void> }

export function Cleanup({
  preview,
  close,
}: {
  preview: () => Promise<CleanupPlan>
  close: () => void
}) {
  const [plan, setPlan] = useState<CleanupPlan>()
  const [busy, setBusy] = useState(false)

  async function review() {
    if (busy) return
    setBusy(true)
    try {
      setPlan(await preview())
    } catch {
      notifyFailure()
    } finally {
      setBusy(false)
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
          <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>
            {t('Delete')}
          </Button>
        </>
      ) : (
        <Button variant="secondary" disabled={busy} onClick={() => void review()}>
          {t('Preview cleanup')}
        </Button>
      )}
    </div>
  )
}
