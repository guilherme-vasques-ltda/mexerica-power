import { LINEAR_VERBS } from '../../../shared/mexerica/linear'
import { t } from '../../i18n'

import { linearVerbLabel } from './copy'

import type { LinearAccountView } from '../../../shared/mexerica/linear'
import type { BotAccess, OwnBot } from '../connector-accounts/types'
import type { useSetLinearBot } from './use-linear'

export function accountDetail(
  account: LinearAccountView,
  name: string = account.name,
): string | undefined {
  const kind = account.source === 'workspace' ? t('Team account') : t('Personal account')
  const organization = account.organization?.name ?? account.organization?.urlKey
  const sameName =
    organization != null &&
    organization.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase()
  const orgText = sameName ? null : organization

  if (account.source === 'workspace') return [kind, orgText].filter(Boolean).join(' · ')

  const tail = account.tokenTail ? t('Key ending in {tail}', { tail: account.tokenTail }) : null
  const joined = [kind, orgText, account.linearUser, tail].filter(Boolean).join(' · ')

  return joined.length > 0 ? joined : undefined
}

export function accountAccess(
  account: LinearAccountView,
  setBot: ReturnType<typeof useSetLinearBot>,
): (bot: OwnBot) => BotAccess {
  return (bot) => {
    const explicit = account.bots.find((grant) => grant.botId === bot.sessionId)
    const verbs = explicit ? explicit.verbs : account.newBots
    const disabled = account.status !== 'active' || setBot.isPending

    return {
      allowed: verbs.length > 0,
      disabled,
      onToggle: (on) =>
        setBot.mutate({
          accountId: account.id,
          botId: bot.sessionId,
          verbs: on ? [...LINEAR_VERBS] : [],
        }),
      verbs: LINEAR_VERBS.map((verb) => ({
        value: verb,
        label: linearVerbLabel(verb),
        checked: verbs.includes(verb),
        onChange: (checked) =>
          setBot.mutate({
            accountId: account.id,
            botId: bot.sessionId,
            verbs: LINEAR_VERBS.filter((each) => (each === verb ? checked : verbs.includes(each))),
          }),
      })),
    }
  }
}
