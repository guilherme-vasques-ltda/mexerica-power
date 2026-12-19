import { useMutation, useQuery } from '@tanstack/react-query'

import { calendlyError } from '../../../shared/mexerica/calendly'
import { parseAtlasError } from '../../api/errors'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { calendlyErrorText } from './copy'

import type { CalendlyAccount, CalendlyEffect } from '../../../shared/mexerica/calendly'

export const calendlyKey = (teamId: string) => [...queryKeys.team(teamId), 'calendly'] as const

const refresh = (teamId: string) => queryClient.invalidateQueries({ queryKey: calendlyKey(teamId) })

/** The person's Calendly accounts; null on a server from before Calendly, which hides it. */
export function useCalendly(teamId: string, enabled = true) {
  return useQuery(
    {
      queryKey: calendlyKey(teamId),
      queryFn: () => window.api.mexericaCalendlyList(teamId),
      enabled: enabled && teamId !== '',
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

export type Bot = { sessionId: string; title: string; avatar?: string; avatarBackground?: string }

/** The person's own Bots in the team, the ones an account can be allowed to. */
export function useOwnBots(teamId: string): Bot[] {
  const rows = useAgentSessions(teamId).data ?? []

  return rows.filter((row) => row.isOwner && isBotRow(row))
}

function failed(title: string, err: unknown) {
  const reason = calendlyError(parseAtlasError(err).code)

  if (reason === 'failed') toast.apiError(title, err)
  else toast.error(title, calendlyErrorText(reason))
}

/** Sends a pasted key; Calendly confirms it on the server before the account appears. */
export function useConnectCalendly(teamId: string) {
  return useMutation(
    {
      mutationFn: (key: string) => window.api.mexericaCalendlyConnect(teamId, key),
      onSuccess: (account) => toast.success(t('{name} connected', { name: account.name })),
      onError: (err) => failed(t('Could not connect Calendly'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useRenameCalendly(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id, name }: { id: string; name: string | null }) =>
        window.api.mexericaCalendlyRename(teamId, id, name),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** What one Bot may do on one account; only that Bot changes. */
export function useCalendlyBot(teamId: string) {
  return useMutation(
    {
      mutationFn: (input: { id: string; botId: string; effects: CalendlyEffect[] }) =>
        window.api.mexericaCalendlySetBot(teamId, input.id, input.botId, input.effects),
      onError: (err) => failed(t('Could not change what this Bot may do'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

export function useDisconnectCalendly(teamId: string) {
  return useMutation(
    {
      mutationFn: (account: CalendlyAccount) =>
        window.api.mexericaCalendlyDisconnect(teamId, account.id),
      onSuccess: (_done, account) =>
        toast.success(t('{name} disconnected', { name: account.name })),
      onError: (err) => failed(t('Could not disconnect'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}
