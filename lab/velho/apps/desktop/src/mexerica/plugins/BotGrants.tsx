// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChatIcon } from '../../components/channels/channelParts'
import { t } from '../../i18n'
import { AccessChoice } from '../device-apps/AccessChoice'

import { newRule } from './auto-rule'
import { AutoRuleFields } from './AutoRuleFields'

import type { AutoRule, Grant, SpendUnit } from './contract'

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
  auto,
}: {
  bots: OwnedBot[]
  grants: Record<string, Grant>
  onChange: (grants: Record<string, Grant>) => void
  disabled: boolean
  /** Only where the server and the service support reading the whole project. */
  overview?: { bots: string[]; onChange: (bots: string[]) => void }
  /** Only where the server sends by rule and the service's spending can be held to a cap. */
  auto?: {
    unit: SpendUnit
    bots: readonly string[]
    acuLimit?: number
    rules: Record<string, AutoRule>
    onChange: (rules: Record<string, AutoRule>) => void
  }
}) {
  const choices: { value: Grant | 'none' | 'limits'; label: string; disabled?: boolean }[] = [
    { value: 'none', label: t('No access') },
    { value: 'status', label: t('Status only') },
    { value: 'approve', label: t('Send after my confirmation') },
  ]
  /** With the rule on, the access reads "Send with limits": the choice and the rule say one thing. */
  const access = (id: string) =>
    grants[id] === 'approve' && auto?.rules[id] ? 'limits' : (grants[id] ?? 'none')
  const blocked = auto?.unit === 'acu' && auto.acuLimit === undefined
  const choose = (id: string, value: Grant | 'none' | 'limits') => {
    const next = { ...grants }

    if (value === 'none') delete next[id]
    else next[id] = value === 'limits' ? 'approve' : value
    onChange(next)
    if (!auto || (value === 'limits') === Boolean(auto.rules[id])) return
    const rules = { ...auto.rules }

    if (value === 'limits') rules[id] = newRule()
    else delete rules[id]
    auto.onChange(rules)
  }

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
                value={access(bot.sessionId)}
                choices={
                  auto && (auto.bots.includes(bot.sessionId) || auto.rules[bot.sessionId])
                    ? [
                        ...choices,
                        {
                          value: 'limits',
                          label: t('Send with limits'),
                          disabled: blocked || !auto.bots.includes(bot.sessionId),
                        },
                      ]
                    : choices
                }
                disabled={disabled}
                ariaLabel={t('Access for {bot}', { bot: bot.title })}
                className="flex-wrap"
                onChange={(value) => choose(bot.sessionId, value)}
              />
            </div>
            {auto?.bots.includes(bot.sessionId) &&
              blocked &&
              grants[bot.sessionId] === 'approve' && (
                <p className="text-xs text-secondary">
                  {t(
                    'Needs an ACU limit on this connection. Connect it again with a limit to turn this on.',
                  )}
                </p>
              )}
            {auto && access(bot.sessionId) === 'limits' && (
              <AutoRuleFields
                unit={auto.unit}
                {...(auto.acuLimit !== undefined ? { acuLimit: auto.acuLimit } : {})}
                rule={auto.rules[bot.sessionId]!}
                disabled={disabled || !auto.bots.includes(bot.sessionId)}
                onChange={(rule) => auto.onChange({ ...auto.rules, [bot.sessionId]: rule })}
              />
            )}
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
