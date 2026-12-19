import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import type { BotAccess, OwnBot } from './types'

/** The actions the account lists one by one for a Bot that may use it. */
export function BotVerbs({
  verbs,
  disabled,
  bot,
  name,
}: {
  verbs: NonNullable<BotAccess['verbs']>
  disabled: boolean | undefined
  bot: OwnBot
  name: string
}) {
  return (
    <div
      role="group"
      aria-label={t('What {bot} may do in {name}', { bot: bot.title, name })}
      className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 pl-8"
    >
      {verbs.map((verb) => (
        <label
          key={verb.value}
          className="flex cursor-pointer items-center gap-1.5 text-[12px] text-main"
        >
          <Checkbox
            checked={verb.checked}
            disabled={disabled}
            onCheckedChange={(checked) => verb.onChange(checked)}
          />
          {verb.label}
        </label>
      ))}
    </div>
  )
}
