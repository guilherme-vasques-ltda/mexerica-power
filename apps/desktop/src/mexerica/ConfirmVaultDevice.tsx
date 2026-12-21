import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '../components/ConfirmDialog'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { queryKeys } from '../lib/query/keys'

import { isVaultConfirmDeclined } from './vault-confirm-contract'

import type { VaultDevice } from '../types/vault'

const badge =
  'shrink-0 rounded bg-state-selected px-1.5 py-0.5 text-[11px] font-normal text-secondary'

/**
 * "Confirm this device" (MEP-658), on another enrolled device this one has not confirmed: the
 * person compares the code on both screens. Until then new items are not locked for it; what
 * it missed reaches it once confirmed.
 */
export function ConfirmVaultDevice({
  userId,
  device,
  mine,
}: {
  userId: string
  device: VaultDevice
  mine: VaultDevice | undefined
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const asked = mine?.state === 'enrolled' && device.id !== mine.id && device.state === 'enrolled'
  const confirmed = useQuery({
    queryKey: [...queryKeys.vault(userId), 'confirmed'],
    queryFn: () => window.api.vaultConfirmedDevices(),
    // Read whenever this device is in the vault: opening the Vault is also when devices that left
    // are forgotten here.
    enabled: mine?.state === 'enrolled',
  })
  const confirm = useMutation({
    mutationFn: () => window.api.vaultConfirmDevice(device.id, device.fingerprint),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.vault(userId) }),
    onError: (err) => {
      if (!isVaultConfirmDeclined(err)) toast.apiError(t('Could not confirm the device'), err)
    },
  })

  if (!asked || !confirmed.data || confirmed.data.includes(device.id)) return null

  return (
    <>
      <span className={badge}>{t('Not confirmed on this device')}</span>
      <Button type="button" size="sm" disabled={confirm.isPending} onClick={() => setOpen(true)}>
        {t('Confirm')}
      </Button>
      <ConfirmDialog
        open={open}
        title={t('Confirm {name}', { name: device.name })}
        description={
          <>
            {t(
              'Open the Vault on {name} and check that it shows this same code. Confirm only if they match: from then on, what you save here can be opened there too.',
              { name: device.name },
            )}
            <span className="mt-2 block font-mono text-main">{device.fingerprint}</span>
          </>
        }
        confirmLabel={t('They match')}
        onConfirm={() => {
          confirm.mutate()
          setOpen(false)
        }}
        onClose={() => setOpen(false)}
      />
    </>
  )
}
