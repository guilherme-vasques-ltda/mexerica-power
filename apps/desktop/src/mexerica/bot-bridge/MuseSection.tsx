// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { bridgeState, connectorUrl } from './connectionState'
import { privateConnectorName } from './dotsState'
import { CONNECTOR_NAME } from './grokSetup'
import { MUSE_EVERY_MINUTES, museSetupMessage, museStateText } from './museState'
import { PrivateAddress } from './PrivateAddress'
import { stateTone, useNow } from './stateText'
import { CopyButton, Step } from './steps'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

/** The connection with Muse: the steps in Muse, and how often it comes by. */
export function MuseSection({
  teamId,
  channel,
  bot,
  credential,
  byLink = false,
}: {
  teamId: string
  channel: string
  bot: BridgeLink
  credential?: string
  /** The server takes the secret in the address: Muse needs only the link, no header. */
  byLink?: boolean
}) {
  const now = useNow()
  const state = bridgeState(bot, channel, now)
  const text = museStateText(state, now)

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-[22px] font-semibold text-main">{bot.name}</h1>
        <p className="flex items-center gap-2 text-[13px] text-secondary" aria-live="polite">
          <StatusDot tone={stateTone(state)} label={text} />
          {text}
        </p>
        <p className="text-[13px] text-secondary">
          {t('Muse keeps running in Muse; Mexerica only carries the conversation to it.')}
        </p>
        <p className="text-[12px] text-tertiary">
          {t(
            'Muse has no way to be notified: it comes by every {n} minutes, so answers take a while.',
            { n: MUSE_EVERY_MINUTES },
          )}
        </p>
      </header>
      <div className="space-y-3">
        <h2 className="text-[16px] font-semibold text-main">{t('How to connect')}</h2>
        {byLink ? (
          <ol className="space-y-4 text-[13px] text-main">
            <Step n={1}>
              <p>
                {t('In Muse, add a custom connector named “{name}” with this address:', {
                  name: privateConnectorName(bot),
                })}
              </p>
              <PrivateAddress
                teamId={teamId}
                channel={channel}
                id={bot.id}
                bot={bot.name}
                service="Muse"
                credential={credential}
              />
            </Step>
            <Step n={2}>
              <p>{t('Paste this message in your chat with Muse, so it comes by on its own:')}</p>
              <CopyButton
                value={museSetupMessage(privateConnectorName(bot))}
                label={t('Copy message for Muse')}
              />
            </Step>
          </ol>
        ) : (
          <ol className="space-y-4 text-[13px] text-main">
            <Step n={1}>
              <p>
                {t('In Muse, add a connector named “{name}” with this address:', {
                  name: CONNECTOR_NAME,
                })}
              </p>
              <CopyButton value={connectorUrl(window.api.apiUrlSync())} label={t('Copy address')} />
            </Step>
            <Step n={2}>
              {credential ? (
                <div className="space-y-1">
                  <p>{t('Under Headers, type Authorization as the name and paste this value:')}</p>
                  <CopyButton value={`Bearer ${credential}`} label={t('Copy value')} />
                  <p className="text-[12px] text-tertiary">
                    {t('It is shown only now. Paste it only in Muse, never in a chat.')}
                  </p>
                </div>
              ) : (
                <p className="text-[12px] text-tertiary">
                  {t(
                    'The value was shown only when you connected. To get a new one, disconnect and connect again.',
                  )}
                </p>
              )}
            </Step>
            <Step n={3}>
              <p>{t('Paste this message in your chat with Muse, so it comes by on its own:')}</p>
              <CopyButton
                value={museSetupMessage(CONNECTOR_NAME)}
                label={t('Copy message for Muse')}
              />
            </Step>
          </ol>
        )}
      </div>
    </div>
  )
}
