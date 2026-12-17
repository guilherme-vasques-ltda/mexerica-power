import { useState } from 'react'
import { Button } from '../../components/ui/button'
import { SettingsRow } from '../voice/SettingsCard'
import { sky } from './copy.ts'
import { JevConsent } from './JevConsent'

export function OwnJevSettings({
  ready,
  consent,
  disabled,
  manage,
  allow,
}: {
  ready: boolean
  consent: boolean
  disabled: boolean
  manage: () => Promise<boolean>
  allow: (yes: boolean) => void
}) {
  const [busy, setBusy] = useState(false)

  return (
    <>
      <SettingsRow
        label={sky('TypeSafe key')}
        description={sky(
          ready ? 'Saved in the macOS Keychain. It is never shown again.' : 'No key saved.',
        )}
        control={
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled || busy}
            onClick={() => {
              setBusy(true)
              void manage()
                .catch(() => false)
                .finally(() => setBusy(false))
            }}
          >
            {sky(ready ? 'Change or remove key' : 'Add the TypeSafe key')}
          </Button>
        }
      />
      <JevConsent
        source="byok"
        consent={consent}
        disabled={disabled || busy || (!ready && !consent)}
        onChange={allow}
        onlyOwnKey
      />
    </>
  )
}
