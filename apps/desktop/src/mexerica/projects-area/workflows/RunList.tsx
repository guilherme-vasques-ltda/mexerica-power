import { orderRuns } from './labels'
import { RunCard } from './RunCard'

import type { Workflow, WorkflowRun } from './model'

export function RunList({
  teamId,
  userId,
  projectId,
  workflow,
  runs,
  conversationTitle,
  selectedId,
  reveal,
}: {
  teamId: string
  userId: string
  projectId: string
  workflow: Workflow
  runs: readonly WorkflowRun[]
  conversationTitle?: string
  selectedId?: string
  reveal: (row: HTMLLIElement | null) => void
}) {
  if (runs.length === 0) return null

  return (
    <div className="border-t border-line-control/60 px-4 py-3">
      <ul className="divide-y divide-line-control/60">
        {orderRuns(runs).map((run) => (
          <li
            key={run.id}
            ref={run.id === selectedId ? reveal : undefined}
            tabIndex={run.id === selectedId ? -1 : undefined}
            className="py-3 first:pt-0 last:pb-0 focus-visible:outline-line-focus"
          >
            <RunCard
              teamId={teamId}
              userId={userId}
              projectId={projectId}
              workflow={workflow}
              run={run}
              showResult={run.id === selectedId}
              conversationTitle={conversationTitle}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
