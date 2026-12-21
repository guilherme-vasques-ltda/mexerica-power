import { modelReportBudget } from './model-visibility.ts'
import { topicRelayVersion } from './topic-relay.ts'

import type { LocalEngine } from '../../../../src/mexerica/engine/contract'

export function advertisedProfiles(state?: LocalEngine) {
  if (!state) return {}
  const withinBudget = modelReportBudget()

  return {
    mexericaEngine: {
      version: 1,
      build: state.build,
      profiles: state.profiles.map(
        ({ instanceId, label, kind, model, sourceInstanceId, ready, models }) => ({
          instanceId,
          botTopicRelay: topicRelayVersion,
          label,
          kind,
          model,
          sourceInstanceId,
          ready,
          ...(models && { models: withinBudget(models) }),
        }),
      ),
    },
  }
}
