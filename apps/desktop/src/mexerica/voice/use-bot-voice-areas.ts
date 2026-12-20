import { queryOptions, useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { refreshBotTranscriptions } from '../bot-tools/use-bot-tools'

import { areaObject, parseAreaResults, parseAreaView, parseSavedArea } from './bot-voice-areas'
import { voiceKey } from './use-voice'

import type { Area, Change, Result, Saved, Values, View } from './bot-voice-areas'

const scopeKey = (userId: string, teamId: string, area: Area) =>
  [...voiceKey(userId), 'bot-areas', teamId, area] as const
const viewKey = (userId: string, teamId: string, area: Area, botId: string) =>
  [...scopeKey(userId, teamId, area), 'bot', botId] as const

const required = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('Unreadable voice settings')

  return value
}

const viewQuery = <A extends Area>(userId: string, teamId: string, area: A, botId: string) =>
  queryOptions({
    queryKey: viewKey(userId, teamId, area, botId),
    queryFn: async () =>
      required(parseAreaView(area, await window.api.mexericaBotVoiceArea(teamId, botId, area))),
  })

export const useBotArea = <A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  botId: string,
  enabled: boolean,
) =>
  useQuery(
    {
      ...viewQuery(userId, teamId, area, botId),
      enabled: enabled && Boolean(userId && teamId && botId),
    },
    queryClient,
  )

export const readBotArea = <A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  botId: string,
) => queryClient.fetchQuery({ ...viewQuery(userId, teamId, area, botId), staleTime: 0 })

export function useBotAreaList<A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  botIds: string[],
  enabled = true,
) {
  return useQuery(
    {
      queryKey: [...scopeKey(userId, teamId, area), 'list', botIds],
      queryFn: async () => {
        const { bots } = areaObject(await window.api.mexericaBotVoiceAreaList(teamId, area, botIds))
        const listed = areaObject(bots)
        const views = new Map<string, View<A>>()

        for (const botId of botIds) {
          const view = parseAreaView(area, listed[botId])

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

function storeView<A extends Area>(userId: string, teamId: string, area: A, receipt: Receipt<A>) {
  queryClient.setQueryData(viewKey(userId, teamId, area, receipt.botId), receipt.view)
}

export async function changeBotArea<A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  botId: string,
  change: Change<A>,
): Promise<Receipt<A>> {
  try {
    const saved = required(
      parseSavedArea(area, await window.api.mexericaSaveBotVoiceArea(teamId, botId, area, change)),
    )
    const receipt = { ...saved, botId }

    storeView(userId, teamId, area, receipt)

    return receipt
  } finally {
    refresh(userId, teamId, area)
  }
}

export async function applyBotArea<A extends Area>(
  userId: string,
  teamId: string,
  area: A,
  value: Values[A] | null,
  bots: { botId: string; ifRevision: string }[],
): Promise<Result<A>[]> {
  try {
    const answer = await window.api.mexericaSaveBotVoiceAreaBatch(teamId, area, { value, bots })
    const parsed = parseAreaResults(area, answer)

    return bots.map(({ botId }) => {
      const result = parsed.get(botId)

      if (result?.ok) storeView(userId, teamId, area, result)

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
) {
  const outcomes = await Promise.allSettled(
    receipts.map(async (receipt) => {
      const answered = await window.api.mexericaSaveBotVoiceArea(teamId, receipt.botId, area, {
        value: receipt.before,
        ifRevision: receipt.view.revision,
      })
      const saved = required(parseSavedArea(area, answered))

      storeView(userId, teamId, area, { ...saved, botId: receipt.botId })
    }),
  )

  refresh(userId, teamId, area)

  return outcomes
}
