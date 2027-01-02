import { useCallback, useEffect, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { MenuItem } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { savedKeysAfterRead } from './contract'
import { VOICE_PROVIDER_INFO } from './providers'

import type { VoiceKey } from './contract'

/**
 * Where the AI sharing notice was declined, the account menu still removes saved voice keys: they
 * need only the person's own sign-in. A server without voice shows none; a read that got no answer
 * keeps the last list and offers a retry.
 */
export function SavedVoiceKeyMenuItems() {
  const [saved, setSaved] = useState<{ keys: VoiceKey[]; offline: boolean }>({
    keys: [],
    offline: false,
  })
  const load = useCallback(
    () =>
      window.api.mexericaVoiceKeys().then(
        (keys) => setSaved((last) => savedKeysAfterRead(last.keys, keys)),
        (err: unknown) =>
          setSaved((last) => savedKeysAfterRead(last.keys, { code: parseAtlasError(err).code })),
      ),
    [],
  )

  useEffect(() => {
    void load()
  }, [load])

  return (
    <>
      {saved.offline && (
        <MenuItem closeOnClick={false} onClick={() => void load()}>
          {t('Try again')}
        </MenuItem>
      )}
      {saved.keys.map((key) => (
        <MenuItem
          key={key.provider}
          onClick={() =>
            void window.api.mexericaRemoveVoiceKey(key.provider).then(load, (err: unknown) => {
              toast.apiError(t('Could not update the voice key'), err)
            })
          }
        >
          {t('Remove my {vendor} voice key', { vendor: VOICE_PROVIDER_INFO[key.provider].name })}
        </MenuItem>
      ))}
    </>
  )
}
