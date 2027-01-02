import { parseAtlasError } from '../api/errors'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'

import type { VaultDevice } from '../types/vault'

export function personalReaders(devices: VaultDevice[], selected: string[], own: string) {
  return devices.filter(
    (device) =>
      device.state === 'enrolled' &&
      selected.includes(device.id) &&
      (device.computer === false || (device.computer === undefined && device.id === own)),
  )
}

export function showReaderBlock(error: unknown, retry: () => void) {
  if (parseAtlasError(error).code !== 'vault_box_in_use') return false
  toast.error(
    t('Nothing was deleted'),
    t(
      'A Vault owner needs to verify a copy on a personal device. Try again once this is resolved.',
    ),
    { action: { label: t('Retry'), onClick: retry } },
  )

  return true
}
