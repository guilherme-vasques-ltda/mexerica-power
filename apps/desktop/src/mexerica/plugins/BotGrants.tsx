// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChatIcon } from '../../components/channels/channelParts'
import { t } from '../../i18n'
import { AccessChoice } from '../device-apps/AccessChoice'

import type { Grant } from './contract'

/** A Bot of the person's own; the face is drawn from its avatar when it has one. */
export type OwnedBot = {
  sessionId: string
  title: string
  avatar?: string
  avatarBackground?: string
}
export function BotGrants({
  bots,
  grants,
  onChange,
  disabled,
  overview,
}: {
  bots: OwnedBot[]
  grants: Record<string, Grant>
  onChange: (grants: Record<string, Grant>) => void
  disabled: boolean
  /** Only where the server and the service support reading the whole project. */
  overview?: { bots: string[]; onChange: (bots: string[]) => void }
}) {
  const choices: { value: Grant | 'none'; label: string }[] = [
    { value: 'none', label: t('No access') },
    { value: 'status', label: t('Status only') },
    { value: 'approve', label: t('Send after my confirmation') },
  ]

  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="mb-2 font-medium">{t('Bot access to this project')}</legend>
      {bots.length === 0 && (
        <p className="text-sm text-secondary">{t('You have no Bots in this team yet.')}</p>
      )}
      <ul className="plugin-bot-grants">
        {bots.map((bot) => (
          <li key={bot.sessionId}>
            <div className="plugin-bot-grant">
              <span className="plugin-bot-who">
                <ChatIcon
                  size={28}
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
                <span className="plugin-bot-name">{bot.title}</span>
              </span>
              <AccessChoice
                value={grants[bot.sessionId] ?? 'none'}
                choices={choices}
                disabled={disabled}
                ariaLabel={t('Access for {bot}', { bot: bot.title })}
                className="flex-wrap"
                onChange={(value) => {
                  const next = { ...grants }

                  if (value === 'none') delete next[bot.sessionId]
                  else next[bot.sessionId] = value
                  onChange(next)
                }}
              />
            </div>
            {overview && (
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={overview.bots.includes(bot.sessionId)}
                  disabled={disabled}
                  onChange={(event) =>
                    overview.onChange(
                      event.target.checked
                        ? [...overview.bots, bot.sessionId]
                        : overview.bots.filter((id) => id !== bot.sessionId),
                    )
                  }
                />
                {t('View project progress in the service')}
              </label>
            )}
          </li>
        ))}
      </ul>
      {overview && (
        <p className="text-sm text-secondary">
          {t(
            'The Bot can read titles, states and the latest reply of every conversation in this project in the service, including ones you did not send through it. It works only while nobody else is in the Bot’s chats, and it sends nothing without your confirmation.',
          )}
        </p>
      )}
    </fieldset>
  )
}
