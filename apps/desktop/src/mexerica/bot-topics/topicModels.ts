// The models a new topic may run on (MEP-1539): each real connection the composer's picker offers,
// with the models it reports. The built-in AI is offered only on the one connection the server proved
// runs this Bot's topics.
import { queryOptions, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { api } from '../../api'
import { queryClient } from '../../lib/query/client'
import { useRuntimeInstancesQuery } from '../../lib/query/runtime'
import { chatEngines } from '../chat/chatEngines'
import { cardName } from '../connect-ai/cardName'
import { useConnectAiLinks } from '../connect-ai/state'

import type { ModelChoice } from './sidechat'
import type { RuntimeInstance } from '../../types/runtime'

export type ModelPlace = { runtimeId: string; place: string }

const NATIVE = 'mexerica-engine'
const MODELS_MS = 60_000

/** Each connection that can take a topic now, named as the picker names it. */
export function modelPlaces(
  runtimes: readonly RuntimeInstance[],
  cards: ReadonlyMap<string, string>,
  nativeRuntimeId: string | undefined,
): ModelPlace[] {
  return chatEngines(runtimes, undefined, cards).flatMap((engine) =>
    engine.places
      .filter(
        (place) =>
          place.blocked === null &&
          (engine.provider !== NATIVE || place.instance.id === nativeRuntimeId),
      )
      .map((place) => ({
        runtimeId: place.instance.id,
        place: [engine.label, place.label, place.detail].filter(Boolean).join(' · '),
      })),
  )
}

export function useModelPlaces(teamId: string, nativeRuntimeId: string | undefined): ModelPlace[] {
  const runtimes = useRuntimeInstancesQuery(teamId).data
  const links = useConnectAiLinks()

  return useMemo(
    () =>
      modelPlaces(
        runtimes ?? [],
        new Map(links.map((link) => [link.runtimeId, cardName(link.card)])),
        nativeRuntimeId,
      ),
    [runtimes, links, nativeRuntimeId],
  )
}

/** Every model the connections report; one that cannot answer now offers none. */
export function topicModelsQuery(teamId: string, places: readonly ModelPlace[]) {
  return queryOptions({
    queryKey: ['team', teamId, 'mexerica-topic-models', places] as const,
    staleTime: MODELS_MS,
    retry: false,
    queryFn: async (): Promise<ModelChoice[]> => {
      const read = await Promise.allSettled(
        places.map((place) => api.atlasGetRuntimeModelConfig(teamId, place.runtimeId, {})),
      )

      return places.flatMap((place, index) => {
        const result = read[index]
        const model =
          result.status === 'fulfilled'
            ? result.value.options.find((option) => option.kind === 'model')
            : undefined

        return (model?.options ?? [])
          .filter((option) => option.value)
          .map((option) => ({
            runtimeId: place.runtimeId,
            modelId: option.value,
            name: option.name || option.value,
            place: place.place,
          }))
      })
    },
  })
}

export function readTopicModels(teamId: string, places: readonly ModelPlace[]) {
  return queryClient.fetchQuery(topicModelsQuery(teamId, places))
}

export function useTopicModels(teamId: string, places: readonly ModelPlace[], enabled: boolean) {
  return useQuery({ ...topicModelsQuery(teamId, places), enabled }, queryClient)
}
