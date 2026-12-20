// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { bridgeState } from './connectionState'
import {
  checkInWords,
  DEFAULT_CHECK_IN,
  dotsSetupMessage,
  dotsStateText,
  privateConnectorName,
} from './dotsState'
import { PrivateAddress } from './PrivateAddress'
import { stateTone, useNow } from './stateText'
import { CopyButton, Step } from './steps'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

/** The connection with Dots: the plugin in ChatGPT, the message for Dots and when it checks in. */
export function DotsSection({
  teamId,
  channel,
  bot,
  credential,
}: {
  teamId: string
  channel: string
  bot: BridgeLink
  credential?: string
}) {
  const now = useNow()
  const state = bridgeState(bot, channel, now)
  const text = dotsStateText(state, now)
  const name = privateConnectorName(bot)

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-[22px] font-semibold text-main">{bot.name}</h1>
        <p className="flex items-center gap-2 text-[13px] text-secondary" aria-live="polite">
          <StatusDot tone={stateTone(state)} label={text} />
          {text}
        </p>
        <p className="text-[13px] text-secondary">
          {t('Dots keeps running in ChatGPT; Mexerica only carries the conversation to it.')}
        </p>
        <p className="text-[12px] text-tertiary">
          {t('Dots checks in {when}, so answers come at those times.', {
            when: checkInWords(DEFAULT_CHECK_IN).text,
          })}
        </p>
      </header>
      <div className="space-y-3">
        <h2 className="text-[16px] font-semibold text-main">{t('How to connect')}</h2>
        <ol className="space-y-4 text-[13px] text-main">
          <Step n={1}>
            <p>
              {t(
                'On a computer, open Plugins in the ChatGPT app or at chatgpt.com/plugins, select +, then “Add custom MCP server”. The phone app cannot add plugins.',
              )}
            </p>
          </Step>
          <Step n={2}>
            <p>{t('In Name, paste this name exactly:')}</p>
            <CopyButton value={name} label={t('Copy name')} />
          </Step>
          <Step n={3}>
            <p>{t('In Server URL, paste the private address:')}</p>
            <PrivateAddress
              teamId={teamId}
              channel={channel}
              id={bot.id}
              service="ChatGPT"
              credential={credential}
            />
          </Step>
          <Step n={4}>
            <p>
              {t(
                'In Authentication, choose “No authentication”. Accept the warning, select “Create as a plugin”, then open it under Personal and select “Install plugin” if it shows.',
              )}
            </p>
          </Step>
          <Step n={5}>
            <p>
              {t(
                'Paste this message in your chat with Dots. It checks in once now and then at the set times:',
              )}
            </p>
            <CopyButton value={dotsSetupMessage(name)} label={t('Copy message for Dots')} />
            <p className="text-[12px] text-tertiary">
              {t(
                'If Dots cannot find the plugin, open Dots’s profile, go to Customize › Plugins and turn “{name}” on.',
                { name },
              )}
            </p>
          </Step>
        </ol>
      </div>
    </div>
  )
}
