import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { AccessChoice } from '../device-apps/AccessChoice'

import { BotFace } from './BotFace'

import type { AccountView, OwnBot } from './types'

/** One Bot of an account without columns of actions: what it may do there and its switch. */
export function BotRow({
  bot,
  account,
}: {
  bot: OwnBot
  account: Pick<AccountView, 'name' | 'access'>
}) {
  const access = account.access?.(bot)

  if (!access) return null
  const on = access.allowed === true

  return (
    <li className="flex flex-wrap items-center gap-2.5 py-1.5">
      <BotFace bot={bot} />
      <span className="min-w-0 flex-1 truncate text-[13px] text-main">{bot.title}</span>
      {on && access.level && access.level.choices.length > 1 && (
        <AccessChoice
          value={access.level.value ?? ''}
          choices={access.level.choices}
          disabled={access.disabled ?? false}
          ariaLabel={t('What {bot} may do in {name}', { bot: bot.title, name: account.name })}
          onChange={access.level.onChange}
        />
      )}
      {on && access.level?.summary && (
        <span className="flex items-center gap-1.5 text-[12px] text-secondary">
          {access.level.summary}
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={access.disabled}
            aria-label={t('Change what {bot} may do in {name}', {
              bot: bot.title,
              name: account.name,
            })}
            onClick={() => access.level?.onChange('custom')}
          >
            {t('Change actions')}
          </Button>
        </span>
      )}
      <span className={on ? 'text-[12px] text-main' : 'text-[12px] text-tertiary'}>
        {access.waiting
          ? t('Permission saved, not running yet')
          : on
            ? t('Can use')
            : t('Cannot use')}
      </span>
      <Switch
        checked={on}
        disabled={access.disabled}
        label={t('Allow {bot} to use {name}', { bot: bot.title, name: account.name })}
        onChange={access.onToggle}
      />
    </li>
  )
}
