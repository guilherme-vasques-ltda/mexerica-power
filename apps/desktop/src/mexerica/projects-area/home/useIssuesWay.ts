// The way into a project's issues and out of them: where the keyboard was, and the Tasks started
// there that the project's list does not have yet.
import { useLayoutEffect, useRef, useState } from 'react'

import type { ProjectPlace } from './address'
import type { RefObject } from 'react'

export function useIssuesWay(
  root: RefObject<HTMLElement | null>,
  open: boolean,
  go: (next: ProjectPlace) => void,
) {
  const [started, setStarted] = useState<{ sessionId: string }[]>([])
  const from = useRef<HTMLElement | null>(null)
  const was = useRef(open)

  useLayoutEffect(() => {
    const closed = was.current && !open
    const target = from.current

    was.current = open
    if (!closed || !target) return
    from.current = null
    if (target.isConnected) target.focus()
    else root.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
  }, [open, root])

  return {
    started,
    openIssues: (issueId?: string) => {
      from.current = document.activeElement as HTMLElement | null
      go({ screen: 'issues', issueId })
    },
    openTask: (sessionId: string) => {
      from.current = null
      setStarted((now) => [...now, { sessionId }])
      go({ screen: 'work', sessionId })
    },
  }
}
