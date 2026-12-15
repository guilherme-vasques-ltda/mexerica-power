import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { TotpAnswer } from './contract'

/**
 * A saved login's one-time code setup key on this computer (MEP-804): whether it is kept, for
 * which sites, and the buttons to set it up, change it, confirm it after the login changed, or
 * remove it. Before any save it says the three things to know: the authenticator app is still
 * needed, the key has no Vault backup, and nothing here makes or enters a code yet. The link and
 * the key are entered and kept outside this window.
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
        {view.state === 'unavailable' &&
          `${t('One-time codes cannot be kept on this computer.')} ${t('This is off for now. It will only work in the installed app on Windows 10 (version 2004) or later.')}`}
        {view.state === 'absent' && t('Not set up on this computer.')}
        {view.state === 'configured' &&
          t('Set up on this computer for {sites}.', { sites: view.origins.join(', ') })}
        {view.state === 'needs_confirmation' &&
          t('This login changed. Confirm that the one-time code still belongs to it.')}
      </p>
      {view.state !== 'unavailable' && (
        <ul className="list-disc space-y-0.5 pl-4 text-[12px] text-tertiary" data-totp-notice>
          <li>{t('Your authenticator app is still needed: keep using it to get each code.')}</li>
          <li>
            {t(
              'The setup key is saved only on this computer, with no backup in the cloud. The app does not sync it or send it to Bots, but any program or terminal running under your account on this computer can read the credentials saved on it.',
            )}
          </li>
          <li>{t('In this version, neither the Vault nor Bots generate or enter the code.')}</li>
        </ul>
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
