import { useState } from 'react'

import { CALENDLY_EFFECTS } from '../../../shared/mexerica/calendly'
import { t } from '../../i18n'
import { effectLabel, levelLabel } from '../connection-policy-labels'
import { ConnectionPolicyConfirm } from '../ConnectionPolicyConfirm'

import { useCalendlyBot } from './use-calendly'

import type { CalendlyAccount, CalendlyEffect } from '../../../shared/mexerica/calendly'
import type { EffectHints, PendingChoice } from '../ConnectionPolicyConfirm'
import type { BotAccess, OwnBot } from '../connector-accounts/types'

type Level = 'read' | 'custom' | 'all'

/** What each action does on Calendly; booking, moving and cancelling e-mail the guests. */
const calendlyHints = (): EffectHints => ({
  read: t('Sees your meetings, guests and open times.'),
  create: t('Books meetings and makes single-use links. Calendly e-mails the guest.'),
  edit: t(
    'Moves meetings to a new time and marks who did not show up. Calendly e-mails the guest.',
  ),
  delete: t('Cancels meetings. Calendly e-mails the guests, and there is no undo.'),
})

const levelOf = (effects: CalendlyEffect[]): Level =>
  effects.length === CALENDLY_EFFECTS.length
    ? 'all'
    : effects.length === 1 && effects[0] === 'read'
      ? 'read'
      : 'custom'

/** The confirmation's wording names the account; the Calendly list itself is written, not the Bot's permissions. */
const choiceFor = (
  account: CalendlyAccount,
  level: 'all' | 'custom',
  bot: string,
): PendingChoice => {
  const entry = {
    connection: `calendly:${account.id}`,
    source: 'personal' as const,
    service: 'calendly',
    name: account.name,
    account: account.email,
    reach: 'dispatch' as const,
    applicableEffects: [...CALENDLY_EFFECTS],
    policy: { mode: 'unset' as const, effects: [], revision: 0 },
  }

  return { level, entries: [entry], fitting: [entry], name: account.name, bot }
}

/**
 * Per Bot access to the person's Calendly accounts, in the same words and steps as every other
 * connection: a Bot starts without access, turning it on lets it read, and choosing the actions or
 * every action asks first. Each change writes only that Bot on that account.
 */
export function useCalendlyAccess(teamId: string) {
  const set = useCalendlyBot(teamId)
  const [pending, setPending] = useState<{
    account: CalendlyAccount
    botId: string
    choice: PendingChoice
  } | null>(null)
  const [effects, setEffects] = useState<CalendlyEffect[]>(['read'])
  const write = (account: CalendlyAccount, botId: string, chosen: CalendlyEffect[]) =>
    set.mutate({ id: account.id, botId, effects: chosen })

  const accessFor =
    (account: CalendlyAccount) =>
    (bot: OwnBot): BotAccess => {
      const chosen = account.bots.find((grant) => grant.botId === bot.sessionId)?.effects ?? []
      const usable = account.status === 'active'
      const pick = (level: Level) => {
        if (level === 'read') return write(account, bot.sessionId, ['read'])
        setEffects(chosen.length > 0 ? chosen : ['read'])
        setPending({ account, botId: bot.sessionId, choice: choiceFor(account, level, bot.title) })
      }

      return {
        allowed: chosen.length > 0,
        disabled: !usable || set.isPending,
        onToggle: (on) => write(account, bot.sessionId, on ? ['read'] : []),
        level: {
          value: chosen.length > 0 ? levelOf(chosen) : null,
          choices: (['read', 'custom', 'all'] as const).map((value) => ({
            value,
            label: levelLabel(value),
          })),
          ...(chosen.length > 0 &&
            levelOf(chosen) === 'custom' && {
              summary: CALENDLY_EFFECTS.filter((effect) => chosen.includes(effect))
                .map(effectLabel)
                .join(', '),
            }),
          onChange: (value) => pick(value as Level),
        },
      }
    }

  const confirm = (
    <ConnectionPolicyConfirm
      pending={pending?.choice ?? null}
      effects={effects}
      onEffects={(next) => setEffects(next.filter((each) => CALENDLY_EFFECTS.includes(each)))}
      onConfirm={() => {
        if (pending) {
          write(
            pending.account,
            pending.botId,
            pending.choice.level === 'all' ? [...CALENDLY_EFFECTS] : effects,
          )
        }
        setPending(null)
      }}
      onClose={() => setPending(null)}
      hints={calendlyHints()}
    />
  )

  return { accessFor, confirm }
}
