// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { isBridgeId } from '../../../shared/mexerica/bot-bridge'

import type { BridgeLink, BridgeOp } from '../../../shared/mexerica/bot-bridge'

const key = (team: string, user: string) =>
  [...queryKeys.team(team), 'external-bots', user] as const

export const externalMention = (id: string) => `bridge:${id}`
export function externalMentionId(value: string) {
  const id = value.startsWith('bridge:') ? value.slice('bridge:'.length) : ''

  return isBridgeId(id) ? id : undefined
}

export async function bridgeCall<T>(teamId: string, op: BridgeOp): Promise<T> {
  const invoke = window.api?.mexericaBotBridge

  if (!invoke) throw new Error('External Bots unavailable')

  return (await invoke(teamId, op)) as T
}

export function decodeLinks(value: unknown): BridgeLink[] {
  if (!Array.isArray(value)) throw new Error('Invalid external Bots response')

  return value.filter((item): item is BridgeLink =>
    Boolean(
      item &&
      isBridgeId(item.id) &&
      typeof item.name === 'string' &&
      typeof item.account === 'string' &&
      item.provider === 'Grok Bot' &&
      item.activation === 'manual' &&
      Array.isArray(item.conversations) &&
      item.conversations.every(
        (c: { channel?: unknown; kind?: unknown }) =>
          c && isBridgeId(c.channel) && (c.kind === 'direct' || c.kind === 'room'),
      ),
    ),
  )
}

export function useExternalBots(teamId: string) {
  const user = useCurrentUser()?.id ?? ''
  const query = useQuery(
    {
      queryKey: key(teamId, user),
      queryFn: async () => decodeLinks(await bridgeCall(teamId, { kind: 'list' })),
      enabled: Boolean(teamId && user && window.api?.mexericaBotBridge),
      gcTime: 0,
      retry: false,
      staleTime: 10_000,
      refetchInterval: (query) => (query.state.data?.length ? 10_000 : false),
      refetchIntervalInBackground: false,
    },
    queryClient,
  )

  return {
    available: query.isSuccess,
    links: query.isSuccess ? (query.data ?? []) : [],
    refresh: () => queryClient.invalidateQueries({ queryKey: key(teamId, user) }),
  }
}

export function chooseExternalDestination(
  links: BridgeLink[],
  channel: string,
  mentions: readonly string[],
): { link?: BridgeLink; refused: boolean } {
  const directed = [...new Set(mentions.filter((id) => id.startsWith('bridge:')))]
  const direct = links.find((bot) =>
    bot.conversations.some((c) => c.channel === channel && c.kind === 'direct'),
  )
  const linked =
    directed.length === 1 ? links.find((bot) => bot.id === externalMentionId(directed[0]!)) : direct
  const grant = linked?.conversations.find((c) => c.channel === channel)

  if (
    directed.length &&
    (directed.length !== 1 ||
      mentions.some((id) => !id.startsWith('bridge:')) ||
      (direct && linked?.id !== direct.id) ||
      !grant)
  )
    return { refused: true }
  if (grant?.paused) return { refused: true }

  return { link: linked && grant ? linked : undefined, refused: false }
}
