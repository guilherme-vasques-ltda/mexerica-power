import { ChatIcon } from '../../components/channels/channelParts'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { useOfficialMcpBot } from './use-official-mcp'

import type {
  OfficialMcpConnection,
  OfficialMcpProvider,
} from '../../../shared/mexerica/official-mcp'
import type { Bot } from './use-official-mcp'
import type { OfficialMcpCardsState } from './use-official-mcp-cards'

/** One switch per Bot of the person: whether it may use this account. */
export function BotSwitches({
  state,
  provider,
  account,
  bots,
}: {
  state: OfficialMcpCardsState
  provider: OfficialMcpProvider
  account: OfficialMcpConnection & { id: string; name: string }
  bots: Bot[]
}) {
  const toggle = useOfficialMcpBot(state.teamId)
  const usable = provider.available && account.status === 'active'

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
            const allowed = account.botIds.includes(bot.sessionId)

            return (
              <li key={bot.sessionId} className="flex items-center gap-2.5 py-1.5">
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
                  disabled={!usable && !allowed}
                  label={t('Allow {bot} to use {name}', { bot: bot.title, name: account.name })}
                  onChange={(next) =>
                    toggle.mutate({
                      id: provider.id,
                      connection: account.id,
                      botId: bot.sessionId,
                      allowed: next,
                    })
                  }
                />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
