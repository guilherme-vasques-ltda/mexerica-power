// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { shownMovedAgentLabel } from '../../../mexerica/chat/localAgentLabel'
import { Avatar } from '../../Avatar'

import { AgentProviderIcon } from './icons'

import type { AgentTimelinePerson, AgentTimelineRuntime } from '../../../api/agent-types'
import type { ReactNode } from 'react'

export function Person({ person }: { person: AgentTimelinePerson }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-secondary">
      <Avatar
        src={person.avatarURL}
        name={person.name}
        size={14}
        className="shrink-0 rounded-full"
      />
      <span className="truncate font-medium">{person.name}</span>
    </span>
  )
}

export function Runtime({ runtime }: { runtime: AgentTimelineRuntime }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-secondary">
      <AgentProviderIcon
        provider={runtime.provider}
        runtimeId={runtime.runtimeId}
        className="h-3 w-3 shrink-0"
      />
      <span className="truncate font-medium">{shownMovedAgentLabel(runtime)}</span>
    </span>
  )
}

export function Rule({
  children,
  title,
  wrap,
}: {
  children: ReactNode
  title?: string
  wrap?: boolean
}) {
  if (wrap)
    return (
      <div dir="auto" className="min-w-0 break-words text-[11.5px] text-tertiary" title={title}>
        {children}
      </div>
    )

  return (
    <div
      className="flex min-w-0 items-center gap-1 overflow-hidden text-[11.5px] whitespace-nowrap text-tertiary"
      title={title}
    >
      {children}
    </div>
  )
}
