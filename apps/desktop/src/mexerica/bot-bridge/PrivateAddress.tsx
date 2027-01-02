// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { hasComputer } from '../computer/here'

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
  bot,
  service,
  credential: initial,
}: {
  teamId: string
  channel: string
  id: string
  /** The Bot's name in this app ("Dots"). */
  bot: string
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
              'Copy it now: it will not be shown again. This address works like a password: whoever has it can read and answer the messages in this conversation in place of {bot}. Paste it only in {service}, never in a message, an email or a screenshot.',
              { bot, service },
            )}
          </p>
        </>
      ) : (
        <>
          <p className="text-[12px] text-tertiary">
            {t(
              'The address is already in {service} and is not shown again. Make a new one only if you lost it or think someone saw it: the current one stops working at once.',
              { service },
            )}
          </p>
          {hasComputer() ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => setAsking(true)}>
              {t('Make a new address')}
            </Button>
          ) : (
            <p className="text-[13px] text-main">
              {t('To make a new address, use the Mexerica app on your computer.')}
            </p>
          )}
        </>
      )}
      <ConfirmDialog
        open={asking}
        title={t('Make a new address?')}
        description={t(
          'The current address stops working at once, and {bot} only answers again after you replace the address in {service}.',
          { bot, service },
        )}
        confirmLabel={t('Make a new address')}
        icon={null}
        onConfirm={async () => {
          try {
            const next = await bridgeCall<{ credential: string }>(teamId, { kind: 'rotate', id })

            if (!/^[\w-]{43}$/u.test(next.credential)) throw new Error('Invalid credential')
            keepFreshCredential(channel, id, next.credential)
            setCredential(next.credential)
            setAsking(false)
            toast.success(t('New address ready. Copy it in the step above.'))
          } catch (error) {
            toast.apiError(t('Could not make a new address'), error)
          }
        }}
        onClose={() => setAsking(false)}
      />
    </div>
  )
}
