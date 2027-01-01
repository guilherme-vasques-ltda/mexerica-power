// Asking for the parts of an issue. Closing the window or pressing cancel stops the request.
import { useCallback, useEffect, useRef, useState } from 'react'

import { locale } from '../../../i18n'
import { ProjectBridgeError } from '../../projects-area/project-bridge'
import { issuesCall } from '../client'

import { newPart } from './createParts'

import type { Where } from '../queries'
import type { Part } from './createParts'

export type SplitPhase =
  'thinking' | 'review' | 'empty' | 'unsupported' | 'limit' | 'busy' | 'failed'

const PHASES: Record<string, SplitPhase> = {
  issue_split_unsupported: 'unsupported',
  issue_split_limit: 'limit',
  issue_split_busy: 'busy',
}

export function useSplit(at: Where, issueId: string) {
  const [phase, setPhase] = useState<SplitPhase>('thinking')
  const [parts, setParts] = useState<Part[]>([])
  const current = useRef<string>(undefined)
  const { teamId, projectId } = at

  const stop = useCallback(() => {
    const requestId = current.current

    current.current = undefined
    if (requestId)
      void issuesCall(teamId, { kind: 'projectIssueSplitCancel', projectId, requestId })
  }, [teamId, projectId])

  const ask = useCallback(() => {
    const requestId = crypto.randomUUID()

    current.current = requestId
    setPhase('thinking')
    issuesCall<{ titles: string[] }>(teamId, {
      kind: 'projectIssueSplit',
      projectId,
      issueId,
      requestId,
      locale,
    }).then(
      ({ titles }) => {
        if (current.current !== requestId) return
        current.current = undefined
        setParts(titles.map(newPart))
        setPhase(titles.length ? 'review' : 'empty')
      },
      (error: unknown) => {
        if (current.current !== requestId) return
        current.current = undefined
        const code = error instanceof ProjectBridgeError ? error.code : undefined

        setPhase(PHASES[code ?? ''] ?? 'failed')
      },
    )
  }, [teamId, projectId, issueId])

  useEffect(() => {
    // After the first paint, so a window mounted and unmounted at once asks nothing.
    const timer = setTimeout(ask)

    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [ask, stop])

  return { phase, parts, setParts, retry: ask }
}
