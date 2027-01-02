// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { withdrawDocument } from './client'

type Props = {
  teamId: string
  id: string
  withdrawKey: string
  onWithdrawn: () => void
}

/** A Wiki capability withdraws a snapshot without accessing its private document. */
export function WikiWithdrawal({ teamId, id, withdrawKey, onWithdrawn }: Props) {
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const running = useRef(false)

  async function withdraw() {
    if (running.current) return
    running.current = true
    setPending(true)
    try {
      await withdrawDocument(teamId, id, withdrawKey)
      onWithdrawn()
    } catch (error) {
      toast.apiError(t('Could not update the document'), error, { fallback: t('Try again.') })
    } finally {
      running.current = false
      setPending(false)
      setConfirming(false)
    }
  }

  return (
    <div className="flex justify-end border-b border-line-control px-3 py-2">
      <Button size="xs" variant="secondary" disabled={pending} onClick={() => setConfirming(true)}>
        {t('Unpublish')}
      </Button>
      <ConfirmDialog
        open={confirming}
        title={t('Remove from the Wiki?')}
        description={t(
          'The team will lose access to the published snapshot. Document access stays the same.',
        )}
        confirmLabel={t('Unpublish')}
        destructive
        onConfirm={withdraw}
        onClose={() => {
          if (!running.current) setConfirming(false)
        }}
      />
    </div>
  )
}
