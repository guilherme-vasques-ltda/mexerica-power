import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { TotpAnswer } from './contract'

/**
 * A saved login's one-time code on this computer (MEP-804): whether it is set up, for which
 * sites, and the buttons to set it up, change it, confirm it after the login changed, or remove
 * it. The link and the code are entered and kept outside this window.
 */
export function TotpPanel({ id, revision }: { id: string; revision: number }) {
  const client = useQueryClient()
  const key = ['vault-totp', id, revision]
  const state = useQuery({ queryKey: key, queryFn: () => window.api.vaultTotpState(id), gcTime: 0 })
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<TotpAnswer>, done?: string) {
    setBusy(true)
    try {
      const answer = await action()

      if (answer.ok && done) toast.success(done)
      if (!answer.ok && answer.code !== 'cancelled')
        toast.error(t('Could not change the one-time code'))
    } catch (err) {
      toast.apiError(t('Could not change the one-time code'), err)
    } finally {
      setBusy(false)
      await client.invalidateQueries({ queryKey: key })
    }
  }

  if (!state.data) return null
  const view = state.data
  const setUp = () =>
    void run(
      () => window.api.vaultTotpSetup(id, revision),
      t('One-time code saved on this computer.'),
    )

  return (
    <div className="space-y-1 border-t border-line pt-2" data-totp-state={view.state}>
      <p className="text-[12px] text-tertiary">{t('One-time code')}</p>
      <p className="text-[12.5px] text-main">
        {view.state === 'unavailable' && t('One-time codes cannot be kept on this computer.')}
        {view.state === 'absent' && t('Not set up on this computer.')}
        {view.state === 'configured' &&
          t('Set up on this computer for {sites}.', { sites: view.origins.join(', ') })}
        {view.state === 'needs_confirmation' &&
          t('This login changed. Confirm that the one-time code still belongs to it.')}
      </p>
      {view.state !== 'unavailable' && (
        <p className="text-[12px] text-tertiary">
          {t('Kept on this computer only. Other devices and Bots never get it.')}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        {view.state === 'absent' && (
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={setUp}>
            {t('Set up…')}
          </Button>
        )}
        {view.state === 'needs_confirmation' && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void run(() => window.api.vaultTotpConfirm(id, revision))}
          >
            {t('Confirm')}
          </Button>
        )}
        {view.state === 'configured' && (
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={setUp}>
            {t('Change…')}
          </Button>
        )}
        {(view.state === 'configured' || view.state === 'needs_confirmation') && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => setRemoving(true)}
          >
            {t('Remove')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={removing}
        title={t('Remove the one-time code?')}
        description={t('Only this computer forgets it. The login stays as it is.')}
        confirmLabel={t('Remove')}
        destructive
        onConfirm={() => {
          setRemoving(false)
          void run(() => window.api.vaultTotpRemove(id))
        }}
        onClose={() => setRemoving(false)}
      />
    </div>
  )
}
