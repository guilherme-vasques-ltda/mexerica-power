import { useMutation, useQueries } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { effectLabel, levelLabel } from '../connection-policy-labels'
import { levelOf, levelsOf, writeFor } from '../connection-policy-view'
import { ConnectionPolicyConfirm } from '../ConnectionPolicyConfirm'
import { connectionPolicyKey } from '../use-connection-policies'

import type {
  ConnectionEffect,
  ConnectionPolicyChange,
  ConnectionPolicyEntry,
} from '../connection-policy-contract'
import type { PolicyLevel } from '../connection-policy-view'
import type { PendingChoice } from '../ConnectionPolicyConfirm'
import type { BotAccess, OwnBot } from './types'

/**
 * Per Bot access to the person's connections through the Bots' saved permissions, read once per
 * Bot. Each change writes one Bot and one connection with the revision shown when it was picked
 * (after a confirmation too), so a change made meanwhile is refused; other Bots and connections
 * never change with it, and every action and chosen actions ask first. Only a
 * Mexerica Plugins account starts closed; the others stay open to the Bots until a choice is saved.
 */
export function usePolicyAccess(teamId: string, bots: OwnBot[]) {
  const results = useQueries(
    {
      queries: bots.map((bot) => ({
        queryKey: connectionPolicyKey(teamId, bot.sessionId),
        queryFn: () => api.atlasConnectionPolicies(teamId, bot.sessionId),
        enabled: teamId !== '',
      })),
    },
    queryClient,
  )
  const [pending, setPending] = useState<{ botId: string; choice: PendingChoice } | null>(null)
  const [effects, setEffects] = useState<ConnectionEffect[]>(['read'])
  const save = useMutation(
    {
      mutationFn: (change: ConnectionPolicyChange) =>
        api.atlasWriteConnectionPolicy(teamId, change),
      onError: (err) => toast.apiError(t('Could not save connection permissions'), err),
      onSettled: (_data, _err, change) =>
        queryClient.invalidateQueries({ queryKey: connectionPolicyKey(teamId, change.botId) }),
    },
    queryClient,
  )
  const entryOf = (botId: string, connection: string) =>
    results[bots.findIndex((bot) => bot.sessionId === botId)]?.data?.connections.find(
      (entry) => entry.connection === connection,
    )
  const send = (
    botId: string,
    entry: ConnectionPolicyEntry,
    level: PolicyLevel,
    chosen?: ConnectionEffect[],
  ) => {
    const write = writeFor(entry, level, chosen)

    if (write) save.mutate({ botId, connection: entry.connection, write })
  }

  /** Whether any Bot's permissions list this connection; otherwise the page says where to go. */
  const knows = (connection: string) =>
    bots.some((bot) => entryOf(bot.sessionId, connection) !== undefined)

  /** The first listed connection whose key matches, for keys the page cannot spell itself. */
  const findKey = (match: (connection: string) => boolean) =>
    results
      .flatMap((result) => result.data?.connections ?? [])
      .find((entry) => match(entry.connection))?.connection

  const accessFor =
    (connection: string) =>
    (bot: OwnBot): BotAccess | null => {
      const entry = entryOf(bot.sessionId, connection)

      if (!entry) return null
      const level = levelOf(entry)
      const levels = levelsOf(entry)
      const pick = (next: PolicyLevel) => {
        if (next === 'all' || next === 'custom') {
          setEffects(entry.policy.mode === 'selected' ? entry.policy.effects : ['read'])
          setPending({
            botId: bot.sessionId,
            choice: {
              level: next,
              entries: [entry],
              fitting: [entry],
              name: entry.name,
              bot: bot.title,
            },
          })
        } else send(bot.sessionId, entry, next)
      }

      const toggle = (on: boolean) => pick(on ? (levels.includes('read') ? 'read' : 'all') : 'none')

      if (level === null && entry.source !== 'composio') {
        return { allowed: true, disabled: save.isPending, onToggle: toggle }
      }

      return {
        allowed: level === null ? null : level !== 'none',
        disabled: save.isPending,
        onToggle: toggle,
        level: {
          value: level,
          choices: levels
            .filter((each) => each !== 'none')
            .map((each) => ({ value: each, label: levelLabel(each) })),
          ...(level === 'custom' && {
            summary: entry.policy.effects.map(effectLabel).join(', '),
          }),
          onChange: (value) => pick(value as PolicyLevel),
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
          send(
            pending.botId,
            pending.choice.entries[0],
            pending.choice.level,
            pending.choice.level === 'custom' ? effects : undefined,
          )
        }
        setPending(null)
      }}
      onClose={() => setPending(null)}
    />
  )

  return { accessFor, knows, findKey, confirm }
}
