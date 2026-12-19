import { CALENDLY_EFFECTS } from '../../../shared/mexerica/calendly'
import { ChatIcon } from '../../components/channels/channelParts'
import { Checkbox } from '../../components/ui/checkbox'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { effectLabel } from '../connection-policy-labels'

import { useCalendlyBot } from './use-calendly'

import type { CalendlyAccount, CalendlyEffect } from '../../../shared/mexerica/calendly'
import type { Bot } from './use-calendly'

/**
 * One switch per Bot of the person: whether it may use this account, and, once on, what it may do
 * (see, create, change, cancel). A Bot starts with no access; turning it on lets it see.
 */
export function CalendlyBots({
  teamId,
  account,
  bots,
}: {
  teamId: string
  account: CalendlyAccount
  bots: Bot[]
}) {
  const set = useCalendlyBot(teamId)
  const usable = account.status === 'active'
  const pick = (botId: string, effects: CalendlyEffect[]) =>
    set.mutate({ id: account.id, botId, effects })

  return (
    <div className="space-y-1.5">
      <p className="text-[12.5px] font-medium text-secondary">
        {t('Bots that can use this account')}
      </p>
      {bots.length === 0 ? (
        <p className="text-[12.5px] text-tertiary">{t('You have no Bots in this team yet.')}</p>
      ) : (
        <ul className="divide-y divide-line-control/45">
          {bots.map((bot) => {
            const effects =
              account.bots.find((grant) => grant.botId === bot.sessionId)?.effects ?? []
            const allowed = effects.length > 0

            return (
              <li key={bot.sessionId} className="space-y-1.5 py-1.5">
                <div className="flex items-center gap-2.5">
                  <ChatIcon
                    size={24}
                    title={bot.title}
                    faces={[
                      {
                        id: bot.sessionId,
                        name: bot.title,
                        agent: {
                          ...(bot.avatar && { avatar: bot.avatar }),
                          ...(bot.avatarBackground && { avatarBackground: bot.avatarBackground }),
                        },
                      },
                    ]}
                  />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-main">{bot.title}</span>
                  <span className="text-[12px] text-tertiary">
                    {allowed ? t('Allowed') : t('No access')}
                  </span>
                  <Switch
                    checked={allowed}
                    disabled={set.isPending || (!usable && !allowed)}
                    label={t('Allow {bot} to use {name}', { bot: bot.title, name: account.name })}
                    onChange={(next) => pick(bot.sessionId, next ? ['read'] : [])}
                  />
                </div>
                {allowed && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 pl-[34px] text-[12.5px]">
                    {CALENDLY_EFFECTS.map((effect) => (
                      <label key={effect} className="flex items-center gap-1.5 text-main">
                        <Checkbox
                          checked={effects.includes(effect)}
                          disabled={set.isPending}
                          onCheckedChange={(checked) =>
                            pick(
                              bot.sessionId,
                              checked
                                ? [...effects, effect]
                                : effects.filter((each) => each !== effect),
                            )
                          }
                        />
                        {effectLabel(effect)}
                      </label>
                    ))}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
