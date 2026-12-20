// The Vault password on the Vault screen (MEP-1017), shown only when the server announces it. A
// computer waiting to join types the password and is in; approval by another device stays, under
// "Other ways". A computer in the Vault creates the password, types it once, or changes it.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { inputClasses } from '../../views/settings/styles'
import { vaultCard } from '../../views/settings/VaultDevices'

import { vaultPasswordQuery } from './query'
import { VaultPasswordForm } from './VaultPasswordForm'

function useUnlock(userId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (secret: string) => window.api.vaultPasswordUnlock(secret),
    onSuccess: () => toast.success(t('Vault password accepted.')),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.vault(userId) }),
    onError: (err) => toast.apiError(t('Could not open the vault'), err),
  })
}

function PasswordInput({ userId, label }: { userId: string; label: string }) {
  const [secret, setSecret] = useState('')
  const unlock = useUnlock(userId)

  return (
    <form
      className="mt-3 flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (secret) unlock.mutate(secret)
      }}
    >
      <label className="block flex-1 text-[12.5px] text-main">
        {t('Vault password')}
        <input
          type="password"
          autoComplete="current-password"
          className={`${inputClasses} mt-1`}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
      </label>
      <Button type="submit" size="sm" disabled={!secret || unlock.isPending}>
        {unlock.isPending ? t('Checking…') : label}
      </Button>
    </form>
  )
}

/** The fingerprint way, as it always was: compared on a device already in the Vault. */
function Fingerprint({ fingerprint }: { fingerprint: string }) {
  return (
    <>
      <p className="mt-1 text-[12.5px] text-tertiary">
        {t(
          'Approve it from a device already in your vault and check that it shows this fingerprint:',
        )}
      </p>
      <p className="mt-2 font-mono text-[13px] text-main">{fingerprint}</p>
    </>
  )
}

/** This computer waits to join: the password first, the other ways folded away. */
export function VaultPasswordJoin({
  userId,
  fingerprint,
}: {
  userId: string
  fingerprint: string
}) {
  const status = useQuery(vaultPasswordQuery(userId))
  const [others, setOthers] = useState(false)

  if (!status.data?.available || !status.data.set)
    return (
      <div className={`${vaultCard} mb-6`}>
        <p className="text-[13px] text-main">{t('This computer waits for approval.')}</p>
        {status.data?.available && (
          <p className="mt-1 text-[12.5px] text-tertiary">
            {t(
              'Your vault has no password yet. Create one on a device already in your vault to join with it next time.',
            )}
          </p>
        )}
        <Fingerprint fingerprint={fingerprint} />
      </div>
    )

  return (
    <div className={`${vaultCard} mb-6`}>
      <p className="text-[13px] text-main">
        {t('Type your vault password to use the vault on this computer.')}
      </p>
      <PasswordInput userId={userId} label={t('Open vault')} />
      <button
        type="button"
        className="mt-3 text-[12.5px] text-secondary underline"
        aria-expanded={others}
        onClick={() => setOthers(!others)}
      >
        {t('Other ways')}
      </button>
      {others && <Fingerprint fingerprint={fingerprint} />}
    </div>
  )
}

/** On a computer in the Vault: create the password, type it once here, or change it. */
export function VaultPasswordCard({ userId }: { userId: string }) {
  const queryClient = useQueryClient()
  const status = useQuery(vaultPasswordQuery(userId))
  const [editing, setEditing] = useState(false)
  const data = status.data

  if (!data?.available) return null
  const done = () => {
    setEditing(false)
    void queryClient.invalidateQueries({ queryKey: queryKeys.vault(userId) })
  }

  if (editing)
    return (
      <div className={`${vaultCard} mb-6`}>
        <p className="mb-2 text-[13px] text-main">
          {data.set ? t('Change the vault password') : t('Create a vault password')}
        </p>
        <VaultPasswordForm changing={data.set} onDone={done} onCancel={() => setEditing(false)} />
      </div>
    )
  if (!data.set)
    return (
      <div className={`${vaultCard} mb-6`}>
        <p className="text-[13px] text-main">{t('Create a vault password')}</p>
        <p className="mt-1 text-[12.5px] text-tertiary">
          {t(
            'With it, you open your vault on a new device just by typing the password, without approving it here.',
          )}
        </p>
        <Button type="button" size="sm" className="mt-3" onClick={() => setEditing(true)}>
          {t('Create password')}
        </Button>
      </div>
    )
  if (!data.unlockedHere)
    return (
      <div className={`${vaultCard} mb-6`}>
        <p className="text-[13px] text-main">
          {t('Type the vault password once on this computer.')}
        </p>
        <p className="mt-1 text-[12.5px] text-tertiary">
          {t(
            'This confirms the password is yours, so this computer keeps your new devices up to date.',
          )}
        </p>
        <PasswordInput userId={userId} label={t('Confirm')} />
      </div>
    )

  return (
    <div className={`${vaultCard} mb-6 flex items-center gap-4`}>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-main">{t('Vault password is on.')}</p>
        <p className="mt-1 text-[12.5px] text-tertiary">
          {t('On a new device, type it to open your vault. It opens everything in your vault.')}
        </p>
      </div>
      <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(true)}>
        {t('Change password')}
      </Button>
    </div>
  )
}
