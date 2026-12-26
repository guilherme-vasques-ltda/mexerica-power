// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { ExternalBotAvatar } from '../../mexerica/bot-bridge/ExternalBotAvatar'
import { Avatar } from '../Avatar'

import { AgentAvatar } from './AgentAvatar'

import type { AgentFace } from '../../api/agent-types'
import type { TeamMember } from '../../types'

/** A teammate, or an agent counted as one; the id of an agent is its session's. */
export type Pickable = Pick<TeamMember, 'id' | 'name' | 'email' | 'avatarURL'> & {
  agent?: AgentFace
  externalLinkId?: string
  /** A teammate's public Bot, whose owner can read the chat it is added to (MEP-207). */
  guest?: true
  reserved?: true
  removed?: true
}

/** The face of a person, a person's photo or an agent's avatar on a disc of the same size. */
export function PersonFace({
  person,
  size,
  className,
}: {
  person: Pickable
  size: number
  className?: string
}) {
  if (!person.agent)
    return (
      <Avatar
        src={person.avatarURL}
        name={person.name}
        size={size}
        className={className}
        removed={person.removed}
      />
    )

  return (
    <span
      className={clsx(
        'relative inline-flex shrink-0 items-center justify-center rounded-full bg-surface-sunken',
        className,
      )}
      style={{ width: size, height: size }}
    >
      {person.externalLinkId ? (
        <ExternalBotAvatar avatar={person.agent.avatar ?? person.avatarURL} size={size} />
      ) : (
        <AgentAvatar
          agentId={person.id}
          avatar={person.agent.avatar}
          avatarBackground={person.agent.avatarBackground}
          provider={person.agent.provider}
          size={size}
        />
      )}
    </span>
  )
}
