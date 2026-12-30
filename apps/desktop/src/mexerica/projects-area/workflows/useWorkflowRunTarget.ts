import { useCallback, useRef } from 'react'

import { flashElement } from '../../../components/agent/panel/chatTarget'

import type { WorkflowList } from './model'

/** Reveals only an exact run from the authorized project list, once per page opening. */
export function useWorkflowRunTarget(
  list: WorkflowList | undefined,
  projectId: string,
  runId: string | undefined,
) {
  const selected = runId
    ? list?.runs.find(
        (run) =>
          run.id === runId &&
          run.projectId === projectId &&
          list.workflows.some(
            (workflow) => workflow.id === run.workflowId && workflow.projectId === projectId,
          ),
      )
    : undefined
  const revealed = useRef<string | undefined>(undefined)
  const selectedId = selected?.id
  const reveal = useCallback(
    (row: HTMLLIElement | null) => {
      if (!row || !selectedId || revealed.current === selectedId) return
      revealed.current = selectedId
      row.focus({ preventScroll: true })
      row.scrollIntoView?.({ block: 'center', behavior: 'instant' })
      flashElement(row)
    },
    [selectedId],
  )

  return { selectedId, reveal }
}
