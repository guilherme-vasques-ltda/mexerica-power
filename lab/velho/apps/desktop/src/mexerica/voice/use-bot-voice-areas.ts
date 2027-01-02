import { queryOptions, useQuery } from '@tanstack/react-query'

import {
  resultsWithReserve,
  savedWithReserve,
  viewWithReserve,
} from '../../../shared/mexerica/voice/bot-area-wire'
import { areaObject } from '../../../shared/mexerica/voice/bot-voice-areas'
import { queryClient } from '../../lib/query/client'
import { refreshBotTranscriptions } from '../bot-tools/use-bot-tools'

import { voiceKey } from './use-voice'

import type { VersionedChange } from '../../../shared/mexerica/voice/bot-area-wire'
import type {
  Area,
  ReadReserveChange,
  Result,
  Saved,
  Values,
  View,
} from '../../../shared/mexerica/voice/bot-voice-areas'

const scopeKey = (userId: string, teamId: string, area: Area) =>
  [...voiceKey(userId), 'bot-areas', teamId, area] as const
const viewKey = (userId: string, teamId: string, area: Area, botId: string, version?: 1) =>
  [...scopeKey(userId, teamId, area), 'bot', botId, version ?? 0] as const
const reserveArgs = (version?: 1): [] | [1] => (version ? [version] : [])

const required = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('Unreadable voice settings')

  return value
}

const viewQuery = <A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  botId: string,
  version?: 1,
) =>
  queryOptions({
    queryKey: viewKey(userId, teamId, area, botId, version),
    queryFn: async () =>
      required(
        viewWithReserve(
          area,
          await window.api.mexericaBotVoiceArea(teamId, botId, area, ...reserveArgs(version)),
          version,
        ),
      ),
  })

export const useBotArea = <A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  botId: string,
  enabled: boolean,
  version?: 1,
) =>
  useQuery(
    {
      ...viewQuery(userId, teamId, area, botId, version),
      enabled: enabled && Boolean(userId && teamId && botId),
    },
    queryClient,
  )

export const readBotArea = <A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  botId: string,
  version?: 1,
) => queryClient.fetchQuery({ ...viewQuery(userId, teamId, area, botId, version), staleTime: 0 })

export function useBotAreaList<A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  botIds: string[],
  enabled = true,
  version?: 1,
) {
  return useQuery(
    {
      queryKey: [...scopeKey(userId, teamId, area), 'list', botIds, version ?? 0],
      queryFn: async () => {
        const { bots } = areaObject(
          await window.api.mexericaBotVoiceAreaList(teamId, area, botIds, ...reserveArgs(version)),
        )
        const listed = areaObject(bots)
        const views = new Map<string, View<A>>()

        for (const botId of botIds) {
          const view = viewWithReserve(area, listed[botId], version)

          if (view) views.set(botId, view)
        }

        return views
      },
      enabled: enabled && Boolean(userId && teamId && botIds.length),
    },
    queryClient,
  )
}

const refresh = (userId: string, teamId: string, area: Area) => {
  void queryClient.invalidateQueries({ queryKey: scopeKey(userId, teamId, area) })
  if (area === 'tools') void refreshBotTranscriptions()
}

export type Receipt<A extends Area> = Saved<A> & { botId: string }

function storeView<A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  receipt: Receipt<A>,
  version?: 1,
) {
  queryClient.setQueryData(viewKey(userId, teamId, area, receipt.botId, version), receipt.view)
}

export async function changeBotArea<A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  botId: string,
  change: VersionedChange<A>,
  version?: 1,
): Promise<Receipt<A>> {
  try {
    const saved = required(
      savedWithReserve(
        area,
        await window.api.mexericaSaveBotVoiceArea(
          teamId,
          botId,
          area,
          change,
          ...reserveArgs(version),
        ),
        version,
      ),
    )
    const receipt = { ...saved, botId }

    storeView(userId, teamId, area, receipt, version)

    return receipt
  } finally {
    refresh(userId, teamId, area)
  }
}

export async function applyBotArea<A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  value: Values[A] | null | undefined,
  bots: { botId: string; ifRevision: string }[],
  version?: 1,
  reserve?: ReadReserveChange,
): Promise<Result<A>[]> {
  try {
    const body =
      value === undefined && reserve !== undefined
        ? { reserve, bots }
        : { value: value ?? null, bots, ...(reserve !== undefined && { reserve }) }
    const answer = await window.api.mexericaSaveBotVoiceAreaBatch(
      teamId,
      area,
      body,
      ...reserveArgs(version),
    )
    const parsed = resultsWithReserve(area, answer, version)

    return bots.map(({ botId }) => {
      const result = parsed.get(botId)

      if (result?.ok) storeView(userId, teamId, area, result, version)

      return result ?? { ok: false, botId, code: 'failed' }
    })
  } finally {
    refresh(userId, teamId, area)
  }
}

export async function undoBotArea<A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  receipts: Receipt<A>[],
  version?: 1,
  restoreReserve?: (receipt: Receipt<A>) => ReadReserveChange | undefined,
) {
  const outcomes = await Promise.allSettled(
    receipts.map(async (receipt) => {
      const reserve = restoreReserve?.(receipt)
      const answered = await window.api.mexericaSaveBotVoiceArea(
        teamId,
        receipt.botId,
        area,
        {
          value: receipt.before,
          ...(reserve !== undefined && { reserve }),
          ifRevision: receipt.view.revision,
        },
        ...reserveArgs(version),
      )
      const saved = required(savedWithReserve(area, answered, version))

      storeView(userId, teamId, area, { ...saved, botId: receipt.botId }, version)
    }),
  )

  refresh(userId, teamId, area)

  return outcomes
}
