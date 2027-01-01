// The issues as a screen of a project: over its chat, which stays as it was.
import { Activity, useEffect, useRef } from 'react'

import { openConnectors } from './openConnectors'
import { ProjectIssues } from './ProjectIssues'
import { useSeen } from './useSeen'

import type { ProjectIssuesProps } from './ProjectIssues'

export function ProjectIssuesArea(props: Omit<ProjectIssuesProps, 'onConnectLinear'>) {
  const root = useRef<HTMLDivElement>(null)
  const seen = useSeen(root)

  // The keyboard comes with the person, unless something inside already took it.
  useEffect(() => {
    if (!root.current?.contains(document.activeElement)) root.current?.focus()
  }, [])

  return (
    <div ref={root} className="project-home-issues" data-issues-area tabIndex={-1}>
      <Activity mode={seen ? 'visible' : 'hidden'}>
        <ProjectIssues {...props} onConnectLinear={() => openConnectors(props.teamId)} />
      </Activity>
    </div>
  )
}
