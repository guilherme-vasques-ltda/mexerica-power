// Mexerica's own options in the composer's @ menu: a model for the request's subtasks (MEP-1380)
// and, in a conversation inside a project, the project's deliverables to cite (MEP-1308).
import { matchDeliverables } from '../projects-area/deliverables/mention'
import { useMentionDeliverables } from '../projects-area/deliverables/useMentionDeliverables'

import { matchModels } from './modelHint'
import { useMentionModelsEnabled } from './preference'
import { useMentionModels } from './useMentionModels'

import type { MentionOption } from '../../components/agent/panel/composerMentionChips'

export function useMentionExtras(
  teamId: string | undefined,
  sessionId: string | undefined,
  query: string | null,
) {
  const modelsEnabled = useMentionModelsEnabled()
  const models = useMentionModels(teamId, modelsEnabled)
  const deliverables = useMentionDeliverables(teamId, sessionId)
  const options: MentionOption[] =
    query === null
      ? []
      : [
          ...matchDeliverables(deliverables, query).map((deliverable): MentionOption => ({
            kind: 'deliverable',
            deliverable,
          })),
          ...(modelsEnabled
            ? matchModels(models, query).map((model): MentionOption => ({ kind: 'model', model }))
            : []),
        ]

  return { modelsEnabled, options }
}
