// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { bridgeState } from './connectionState'
import { CheckInHoursForm } from './CheckInHoursForm'
import { CheckInSchedule, ManualCheckIn } from './CheckInSetup'
import {
  dotsLateText,
  dotsManualMessage,
  dotsScheduleMessage,
  dotsScheduleText,
  dotsStateText,
  linkHours,
  missedCheckIn,
  missedCheckInHelp,
  privateConnectorName,
} from './dotsState'
import { PendingRequests } from './PendingRequests'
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
  editHours,
  refresh,
}: {
  teamId: string
  channel: string
  bot: BridgeLink
  credential?: string
  /** The server stores the hours, so the owner may change them here. */
  editHours: boolean
  refresh: () => Promise<unknown>
}) {
  const now = useNow()
  const state = bridgeState(bot, channel, now)
  const missed = missedCheckIn(bot, channel, now)
  const name = privateConnectorName(bot)
  const hours = linkHours(bot)
  const text = dotsStateText(state, now)
  const checkedIn = state.kind === 'checked-in' && state.at !== null
  const steps = (
    <ol className="space-y-4 text-[13px] text-main">
      <Step n={1}>
        <p>
          {t(
            'On a computer, open “Plugins” in the ChatGPT app or at chatgpt.com/plugins, select “+”, then “Add custom MCP server”. The phone app cannot add plugins.',
          )}
        </p>
      </Step>
      <Step n={2}>
        <p>{t('In “Name”, paste this name exactly:')}</p>
        <CopyButton value={name} label={t('Copy name')} />
      </Step>
      <Step n={3}>
        <p>{t('In “Server URL”, paste the private address:')}</p>
        <PrivateAddress
          teamId={teamId}
          channel={channel}
          id={bot.id}
          bot={bot.name}
          service="ChatGPT"
          credential={credential}
        />
      </Step>
      <Step n={4}>
        <p>
          {t(
            'In “Authentication”, choose “No authentication”: the address itself is the protection. ChatGPT shows a safety warning; accept it.',
          )}
        </p>
      </Step>
      <Step n={5}>
        <p>
          {t(
            'Select “Create as a plugin”. If “Install plugin” shows when you open it under “Personal”, select it too.',
          )}
        </p>
      </Step>
      <Step n={6}>
        <ManualCheckIn service="Dots" message={dotsManualMessage(name)} />
        <p className="text-[12px] text-tertiary">
          {t(
            'If Dots cannot find the plugin, in ChatGPT open Dots’s profile, go to “Customize › Plugins” and turn “{name}” on.',
            { name },
          )}
        </p>
      </Step>
    </ol>
  )

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-[22px] font-semibold text-main">{bot.name}</h1>
        <p className="flex items-center gap-2 text-[13px] text-secondary" aria-live="polite">
          <StatusDot tone={missed === undefined ? stateTone(state) : 'warning'} label={text} />
          {text}
        </p>
        {missed !== undefined && (
          <div className="space-y-1 text-[13px]">
            <p className="text-status-warning">{dotsLateText(missed, hours.timeZone)}</p>
            <p className="text-secondary">{missedCheckInHelp(bot.name)}</p>
          </div>
        )}
        <PendingRequests bots={[bot]} channel={channel} />
      </header>
      <details className="text-[13px]" open={!checkedIn || missed !== undefined}>
        <summary className="cursor-pointer text-main">
          {checkedIn ? t('See the connection steps') : t('How to connect')}
        </summary>
        <div className="mt-3">{steps}</div>
      </details>
      <CheckInSchedule service="ChatGPT" message={dotsScheduleMessage(name, hours)}>
        <p>{dotsScheduleText(hours)}</p>
        {editHours && (
          <CheckInHoursForm
            key={`${String(hours.from)}-${String(hours.to)}-${hours.timeZone}`}
            teamId={teamId}
            id={bot.id}
            hours={hours}
            refresh={refresh}
          />
        )}
      </CheckInSchedule>
    </div>
  )
}
