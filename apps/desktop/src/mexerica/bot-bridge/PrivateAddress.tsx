// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { privateConnectorUrl } from './connectionState'
import { keepFreshCredential } from './freshCredential'
import { CopyButton } from './steps'
import { bridgeCall } from './useExternalBots'

/**
 * The connection's private address: copied, never written on screen, shown only right after it
 * is made. "New address" makes another one; the old one stops working at once.
 */
export function PrivateAddress({
  teamId,
  channel,
  id,
  service,
  credential: initial,
}: {
  teamId: string
  channel: string
  id: string
  /** The app the address is pasted in, as the person knows it ("ChatGPT", "Muse"). */
  service: string
  credential?: string
}) {
  const [credential, setCredential] = useState(initial)
  const [asking, setAsking] = useState(false)

  return (
    <div className="space-y-2">
      {credential ? (
        <>
          <CopyButton
            value={privateConnectorUrl(window.api.apiUrlSync(), credential)}
            label={t('Copy address')}
          />
          <p className="text-[12px] text-tertiary">
            {t(
              'It is shown only now. Whoever has this address talks to the Bot in this conversation, so paste it only in {service}, never in a chat.',
              { service },
            )}
          </p>
        </>
      ) : (
        <p className="text-[12px] text-tertiary">
          {t('The address was shown only when you connected. Make a new one to copy it again.')}
        </p>
      )}
      <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(true)}>
        {t('Make a new address')}
      </Button>
      <ConfirmDialog
        open={asking}
        title={t('Make a new address?')}
        description={t(
          'The current address stops working at once. Paste the new one in {service}.',
          { service },
        )}
        confirmLabel={t('Make a new address')}
        icon={null}
        onConfirm={async () => {
          try {
            const next = await bridgeCall<{ credential: string }>(teamId, { kind: 'rotate', id })

            if (!/^[\w-]{43}$/u.test(next.credential)) throw new Error('Invalid credential')
            keepFreshCredential(channel, next.credential)
            setCredential(next.credential)
            setAsking(false)
          } catch (error) {
            toast.apiError(t('Could not make a new address'), error)
          }
        }}
        onClose={() => setAsking(false)}
      />
    </div>
  )
}
