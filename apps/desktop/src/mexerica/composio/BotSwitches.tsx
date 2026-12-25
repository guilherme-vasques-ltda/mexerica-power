import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { BotFace } from '../connector-accounts/BotFace'

import type { OwnBot } from '../connector-accounts/types'
import type { useBotsToConfirm } from './use-bot-access'

export function BotSwitches({
  name,
  bots,
  busy,
  isOn,
  onChange,
}: {
  name: string
  bots: (OwnBot & { madeByOwner?: boolean })[]
  busy: boolean
  isOn: (id: string) => boolean
  onChange: (id: string, on: boolean) => void
}) {
  return (
    <ul className="max-h-72 divide-y divide-line-control/45 overflow-y-auto">
      {bots.map((bot) => (
        <li key={bot.sessionId} className="flex items-center gap-2.5 py-1.5">
          <BotFace bot={bot} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] text-main">{bot.title}</span>
            {bot.madeByOwner === false && (
              <span className="block text-[12px] text-status-warning">
                {t('We could not confirm who made this Bot')}
              </span>
            )}
          </span>
          <Switch
            checked={isOn(bot.sessionId)}
            disabled={busy}
            label={t('Allow {bot} to use {name}', { bot: bot.title, name })}
            onChange={(on) => onChange(bot.sessionId, on)}
          />
        </li>
      ))}
    </ul>
  )
}

/** The Bots all is about to turn on, by name, each of which may be turned off first. */
export function AllBotsList({
  name,
  list,
  busy,
  off,
  setOff,
}: {
  name: string
  list: ReturnType<typeof useBotsToConfirm>
  busy: boolean
  off: string[]
  setOff: (change: (now: string[]) => string[]) => void
}) {
  return (
    <>
      {list.data ? (
        list.data.bots.length > 0 && (
          <>
            <p className="text-[12.5px] text-main">
              {t('These Bots will be turned on. Turn off any you do not want:')}
            </p>
            <BotSwitches
              name={name}
              bots={list.data.bots}
              busy={busy}
              isOn={(id) => !off.includes(id)}
              onChange={(id, on) =>
                setOff((now) => (on ? now.filter((each) => each !== id) : [...now, id]))
              }
            />
          </>
        )
      ) : list.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-[12.5px] text-main">
          {t('Could not load your Bots. Try again before allowing all of them.')}
          <Button type="button" size="xs" variant="secondary" onClick={() => void list.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      ) : (
        <p role="status" className="text-[12.5px] text-tertiary">
          {t('Loading...')}
        </p>
      )}
      <p className="text-[12.5px] text-secondary">
        {t(
          'A Bot made by another Bot or by an automation never gets more access than whoever made it.',
        )}
      </p>
    </>
  )
}
