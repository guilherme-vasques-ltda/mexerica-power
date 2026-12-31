// The models of the team's active, connected providers, for the composer's @ menu.
// It reuses the same model settings read the chat's picker already loads.
import { useQueries } from '@tanstack/react-query'
import { useMemo } from 'react'

import { api } from '../../api'
import { splitProvider } from '../../components/agent/panel/modelSelectorParts'
import { usable } from '../../lib/agentName'
import { modelChoiceLabel } from '../../lib/configLabels'
import { isDefaultModel } from '../../lib/modelChoices'
import { queryKeys } from '../../lib/query/keys'
import { useRuntimeInstancesQuery } from '../../lib/query/runtime'
import { chatModelProvider } from '../chat/chatModelOrigin'

import type { SessionConfigState } from '../../api/session-config-types'
import type { MentionModel } from './modelHint'

const MODELS_STALE_MS = 60_000

function optionsToModels(runtimeId: string, state: SessionConfigState | undefined): MentionModel[] {
  const model = state?.options.find((option) => option.kind === 'model')

  if (!model) return []

  return model.options.flatMap((choice) => {
    if (isDefaultModel(choice.value, choice.name)) return []
    const provider = chatModelProvider(choice.name, choice.value)
    const label = splitProvider(modelChoiceLabel(choice))[1]

    return [{ value: choice.value, label, provider, runtimeId }]
  })
}

/** Read once per minute at most, so the @ menu opens with its models already there. */
export function useMentionModels(teamId: string | undefined, enabled: boolean) {
  const data = useRuntimeInstancesQuery(teamId).data
  const runtimes = useMemo(() => (enabled ? (data ?? []).filter(usable) : []), [data, enabled])
  const results = useQueries({
    queries: runtimes.map((instance) => ({
      queryKey: queryKeys.runtimeMentionModels(teamId ?? '', instance.id),
      queryFn: () => api.atlasGetRuntimeModelConfig(teamId ?? '', instance.id, {}),
      enabled: Boolean(teamId && enabled),
      staleTime: MODELS_STALE_MS,
    })),
  })

  return useMemo(() => {
    const seen = new Set<string>()
    const models: MentionModel[] = []
    const reviewers: MentionModel[] = []

    runtimes.forEach((runtime, index) => {
      for (const model of optionsToModels(runtime.id, results[index]?.data)) {
        if (
          runtime.kind === 'local' &&
          runtime.local?.online &&
          !runtime.local.shared &&
          runtime.local.signedIn === true &&
          runtime.provider !== 'mexerica-engine'
        )
          reviewers.push({ ...model, reviewerComputer: runtime.label, required: true })
        const key = `${model.provider}\u0000${model.value}`

        if (seen.has(key)) continue
        seen.add(key)
        models.push(model)
      }
    })

    return { models, reviewers }
  }, [runtimes, results])
}
