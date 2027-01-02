import { ChatIcon } from '../../components/channels/channelParts'
import { Checkbox } from '../../components/ui/checkbox'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import type { AccountView, BotAccess, BotVerb, OwnBot } from './types'

function VerbHeader({ verbs }: { verbs: BotVerb[] }) {
  return (
    <thead>
      <tr className="text-[12px] font-medium text-tertiary">
        <th scope="col" className="w-full pb-1.5 text-left font-medium">
          <span className="sr-only">{t('Bot')}</span>
        </th>
        {verbs.map((verb) => (
          <th key={verb.value} scope="col" className="w-20 pb-1.5 text-center font-medium">
            {verb.label}
          </th>
        ))}
        <th scope="col" className="w-24 pb-1.5 text-right font-medium">
          <span className="sr-only">{t('Can use')}</span>
        </th>
        <th scope="col" className="w-12 pb-1.5" />
      </tr>
    </thead>
  )
}

function VerbRow({
  bot,
  access,
  name,
  verbs,
}: {
  bot: OwnBot
  access: BotAccess
  name: string
  verbs: BotVerb[]
}) {
  const on = access.allowed === true

  return (
    <tr className="border-t border-line-control/45">
      <th scope="row" className="py-1.5 pr-2 text-left font-normal">
        <span className="flex min-w-0 items-center gap-2.5">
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
          <span className="truncate text-[13px] text-main">{bot.title}</span>
        </span>
      </th>
      {verbs.map((column) => {
        const verb = access.verbs?.find((each) => each.value === column.value)

        if (!verb) return <td key={column.value} className="px-1 py-1.5" />

        return (
          <td key={column.value} className="px-1 py-1.5 text-center">
            <Checkbox
              checked={verb.checked}
              disabled={access.disabled}
              aria-label={t('{action} for {bot}', { action: verb.label, bot: bot.title })}
              onCheckedChange={(checked) => verb.onChange(checked)}
            />
          </td>
        )
      })}
      <td className="py-1.5 pr-2 text-right">
        <span className={on ? 'text-[12px] text-main' : 'text-[12px] text-tertiary'}>
          {access.waiting
            ? t('Permission saved, not running yet')
            : on
              ? t('Can use')
              : t('Cannot use')}
        </span>
      </td>
      <td className="py-1.5 text-right">
        <Switch
          checked={on}
          disabled={access.disabled}
          label={t('Allow {bot} to use {name}', { bot: bot.title, name })}
          onChange={access.onToggle}
        />
      </td>
    </tr>
  )
}

/** One row per Bot, with the account's actions lined up in columns under a single header. */
export function BotVerbsTable({
  account,
  bots,
}: {
  account: Pick<AccountView, 'name' | 'access'>
  bots: OwnBot[]
}) {
  const rows = bots.flatMap((bot) => {
    const access = account.access?.(bot)

    return access?.verbs ? [{ bot, access, verbs: access.verbs }] : []
  })
  const verbs = rows[0]?.verbs ?? []

  if (rows.length === 0) return null

  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[560px] table-fixed border-collapse">
        <VerbHeader verbs={verbs} />
        <tbody>
          {rows.map(({ bot, access, verbs: rowVerbs }) => (
            <VerbRow
              key={bot.sessionId}
              bot={bot}
              access={access}
              name={account.name}
              verbs={rowVerbs}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}
