// Mexerica's own options in the composer's @ menu: a model for the request's subtasks (MEP-1380)
// and, in a conversation inside a project, the project's deliverables to cite (MEP-1308).
import { useBergaCapability } from '../berga/queries'
import { useTodoistDraftOffer } from '../todoist/use-draft-offer'
import { matchDeliverables } from '../projects-area/deliverables/mention'
import { useMentionDeliverables } from '../projects-area/deliverables/useMentionDeliverables'

import { matchModels } from './modelHint'
import { useMentionModelsEnabled } from './preference'
import { useMentionModels } from './useMentionModels'

import type { TodoistDraftDestination } from '../todoist/draft-destination'
import type { MentionOption } from '../../components/agent/panel/composerMentionChips'

export function useMentionExtras(
  teamId: string | undefined,
  sessionId: string | undefined,
  query: string | null,
  todoistScope?: TodoistDraftDestination,
  berga?: boolean,
) {
  const modelsEnabled = useMentionModelsEnabled()
  const requiredReviewer = useBergaCapability(berga ? teamId : undefined, 'requiredReviewer')
  const { models, reviewers } = useMentionModels(teamId, modelsEnabled || requiredReviewer)
  const deliverables = useMentionDeliverables(teamId, sessionId)
  const todoist = useTodoistDraftOffer(todoistScope, query)
  const options: MentionOption[] =
    query === null
      ? []
      : [
          ...(todoist ? [todoist] : []),
          ...matchDeliverables(deliverables, query).map((deliverable): MentionOption => ({
            kind: 'deliverable',
            deliverable,
          })),
          ...(requiredReviewer
            ? matchModels(reviewers, query).map((model): MentionOption => ({
                kind: 'reviewer',
                model,
              }))
            : []),
          ...(modelsEnabled
            ? matchModels(models, query).map((model): MentionOption => ({ kind: 'model', model }))
            : []),
        ]

  return { modelsEnabled, options }
}
