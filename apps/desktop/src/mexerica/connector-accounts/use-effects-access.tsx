import { useState } from 'react'

import { CONNECTION_EFFECTS } from '../connection-policy-contract'
import { effectLabel, levelLabel } from '../connection-policy-labels'
import { ConnectionPolicyConfirm } from '../ConnectionPolicyConfirm'

import type { ConnectionEffect } from '../connection-policy-contract'
import type { EffectHints, PendingChoice } from '../ConnectionPolicyConfirm'
import type { BotAccess, OwnBot } from './types'

type Level = 'read' | 'custom' | 'all'

/** An account whose own list says what each Bot may do on it. */
export type EffectsAccount = {
  id: string
  name: string
  email: string
  usable: boolean
  bots: readonly { botId: string; effects: ConnectionEffect[] }[]
}

const levelOf = (effects: ConnectionEffect[]): Level =>
  effects.length === CONNECTION_EFFECTS.length
    ? 'all'
    : effects.length === 1 && effects[0] === 'read'
      ? 'read'
      : 'custom'

/** The confirmation's wording names the account; its own list is written, not the Bot's permissions. */
const choiceFor = (
  service: string,
  account: EffectsAccount,
  level: 'all' | 'custom',
  bot: string,
): PendingChoice => {
  const entry = {
    connection: `${service}:${account.id}`,
    source: 'personal' as const,
    service,
    name: account.name,
    account: account.email,
    reach: 'dispatch' as const,
    applicableEffects: [...CONNECTION_EFFECTS],
    policy: { mode: 'unset' as const, effects: [], revision: 0 },
  }

  return { level, entries: [entry], fitting: [entry], name: account.name, bot }
}

/**
 * Per Bot access to an account that tells reading, creating, editing and deleting apart, in the same
 * words and steps as every other connection: a Bot starts without access, turning it on lets it read,
 * and choosing the actions or every action asks first. Each change writes only that Bot.
 */
export function useEffectsAccess({
  service,
  hints,
  busy,
  write,
}: {
  service: string
  /** What each action does on this service. */
  hints: EffectHints
  busy: boolean
  write: (accountId: string, botId: string, effects: ConnectionEffect[]) => void
}) {
  const [pending, setPending] = useState<{
    accountId: string
    botId: string
    choice: PendingChoice
  } | null>(null)
  const [effects, setEffects] = useState<ConnectionEffect[]>(['read'])

  const accessFor =
    (account: EffectsAccount) =>
    (bot: OwnBot): BotAccess => {
      const chosen = account.bots.find((grant) => grant.botId === bot.sessionId)?.effects ?? []
      const pick = (level: Level) => {
        if (level === 'read') return write(account.id, bot.sessionId, ['read'])
        setEffects(chosen.length > 0 ? chosen : ['read'])
        setPending({
          accountId: account.id,
          botId: bot.sessionId,
          choice: choiceFor(service, account, level, bot.title),
        })
      }

      return {
        allowed: chosen.length > 0,
        disabled: !account.usable || busy,
        onToggle: (on) => write(account.id, bot.sessionId, on ? ['read'] : []),
        level: {
          value: chosen.length > 0 ? levelOf(chosen) : null,
          choices: (['read', 'custom', 'all'] as const).map((value) => ({
            value,
            label: levelLabel(value),
          })),
          ...(chosen.length > 0 &&
            levelOf(chosen) === 'custom' && {
              summary: CONNECTION_EFFECTS.filter((effect) => chosen.includes(effect))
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
      onEffects={setEffects}
      onConfirm={() => {
        if (pending) {
          write(
            pending.accountId,
            pending.botId,
            pending.choice.level === 'all' ? [...CONNECTION_EFFECTS] : effects,
          )
        }
        setPending(null)
      }}
      onClose={() => setPending(null)}
      hints={hints}
    />
  )

  return { accessFor, confirm }
}
