import { modelReportBudget } from './model-visibility.ts'
import { topicRelayVersion } from './topic-relay.ts'

import type { readBinding } from './bindings.ts'
import type { LocalEngine } from './catalog-profile.ts'

const revisions = new WeakMap<LocalEngine, Map<string, string>>()

export function recordPublicSearch(
  state: LocalEngine,
  instanceId: string,
  binding: Awaited<ReturnType<typeof readBinding>>,
) {
  if (
    binding.kind ||
    binding.protocol !== 'anthropic-messages' ||
    binding.baseUrl !== 'https://api.anthropic.com/v1' ||
    !binding.key.startsWith('sk-ant-api')
  )
    return
  const profiles = revisions.get(state) ?? new Map<string, string>()

  profiles.set(instanceId, binding.revision)
  revisions.set(state, profiles)
}

export function advertisedProfiles(state?: LocalEngine) {
  if (!state) return {}
  const withinBudget = modelReportBudget()
  const search = revisions.get(state)

  const profiles = state.profiles.map(
    ({
      instanceId,
      label,
      card,
      kind,
      model,
      sourceInstanceId,
      ready,
      models,
      decisionModels,
      piConnection,
    }) => ({
      instanceId,
      botTopicRelay: topicRelayVersion,
      label,
      ...(kind === 'card' && card !== 'other' && { company: card }),
      kind,
      model,
      sourceInstanceId,
      ready,
      ...(piConnection && { piConnection }),
      ...(models && { models: withinBudget(models) }),
      ...(decisionModels?.length && { decisionModels: withinBudget(decisionModels) }),
      ...(search?.has(instanceId) && { publicSearchRevision: search.get(instanceId) }),
    }),
  )

  return {
    mexericaEngine: {
      version: 1,
      build: state.build,
      // After every connection's offered models, which the report has to carry first.
      profiles: profiles.map((row, index) => {
        const hidden = state.profiles[index]?.hiddenModels

        return { ...row, ...(hidden && { hiddenModels: withinBudget(hidden) }) }
      }),
    },
  }
}
