import { useCallback, useEffect, useState } from 'react'

import { MenuItem } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { VOICE_PROVIDER_INFO } from './providers'

import type { VoiceKey } from './contract'

/**
 * Where the AI sharing notice was declined, the account menu still removes saved voice keys: they
 * need only the person's own sign-in. A server without voice shows none.
 */
export function SavedVoiceKeyMenuItems() {
  const [keys, setKeys] = useState<VoiceKey[]>([])
  const load = useCallback(
    () =>
      window.api.mexericaVoiceKeys().then(setKeys, () => {
        setKeys([])
      }),
    [],
  )

  useEffect(() => {
    void load()
  }, [load])

  return keys.map((saved) => (
    <MenuItem
      key={saved.provider}
      onClick={() =>
        void window.api.mexericaRemoveVoiceKey(saved.provider).then(load, (err: unknown) => {
          toast.apiError(t('Could not update the voice key'), err)
        })
      }
    >
      {t('Remove my {vendor} voice key', { vendor: VOICE_PROVIDER_INFO[saved.provider].name })}
    </MenuItem>
  ))
}
