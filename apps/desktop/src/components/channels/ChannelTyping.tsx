// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { t } from '../../i18n'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { runtimeTypingIn } from '../../lib/runtimeExecution'
import { isPostDraft } from '../../mexerica/live-reply/postDrafts'
import { ChatWaitingNotices } from '../../mexerica/slow-start/ChatWaitingNotices'
import { LoadingText } from '../agent/panel/partChrome'

import { heldWords } from './botWork'
import { ChatIcon } from './channelParts'

import type { AgentPersistedMessage, ChannelAgent, ChannelFace } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

const faceOf = (agent: ChannelAgent): ChannelFace => ({
  id: agent.sessionId,
  name: agent.title,
  agent,
})

/**
 * What the line says while several agents work at once: who they are. One step
 * cannot speak for all of them, and six steps are six lines, so the crowd is
 * named instead and the chat keeps its one line.
 */
function crowdWords(names: string[]): string {
  const [first = '', second = '', ...rest] = names

  if (rest.length === 0) return t('{first} and {second} are working…', { first, second })

  return rest.length === 1
    ? t('{first}, {second} and 1 other are working…', { first, second })
    : t('{first}, {second} and {count} others are working…', { first, second, count: rest.length })
}

function typingLabel(faces: ChannelFace[], words: string): string {
  if (faces.length === 1) return t('{name} is thinking', { name: faces[0].name })

  return words
}

/**
 * An agent's turn as this viewer knows it: their own reading of the session, which only
 * its owner and those it is shared with have, else the chat's listing, which tells every
 * member that it is at work here and gives none of its words.
 */
const stateIn = (
  states: ReadonlyMap<string, RuntimeExecution>,
  agent: ChannelAgent | undefined,
): RuntimeExecution | undefined => (agent && states.get(agent.sessionId)) ?? agent?.runtimeState

function typingWords(
  working: ChannelAgent[],
  fallback: boolean,
  previous: string,
  states: ReadonlyMap<string, RuntimeExecution>,
): string {
  if (fallback) return ''
  if (working.length > 1) return crowdWords(working.map((agent) => agent.title))

  return heldWords(previous, stateIn(states, working[0]), working.length === 1)
}

/**
 * One line under the chat while agents work: their faces, and — when one works
 * alone — what it is doing in its own words. The line is the agent panel's
 * shimmering `LoadingText`, so a step gives way to the next in place rather than
 * redrawing the chat, and the faces are the chat's own icon, which already draws
 * a crowd as one cluster of three.
 */
export function Typing({
  agents,
  channelId,
  fallbackBot,
  messages,
  canReply = false,
}: {
  agents: ChannelAgent[]
  channelId: string
  /** The chat's posts; with them, a long wait says something under the line. */
  messages?: readonly AgentPersistedMessage[]
  canReply?: boolean
  /** Shown in the existing "Thinking…" row when a 1:1 Bot or its sub-Task works without a live typing line. */
  fallbackBot?: ChannelAgent
}) {
  const states = useAgentRuntimeStates()
  const working = agents.filter((agent) => {
    const snapshot = stateIn(states, agent)

    // A turn held on a question or on a tool approval runs no step, whatever its
    // held call's status says: the card it put in the chat is what answers it.
    return runtimeTypingIn(snapshot, channelId) && !snapshot?.requests?.length
  })
  const fallback = working.length === 0 && fallbackBot !== undefined
  const shown = fallback ? [fallbackBot] : working
  const atWork = shown.length > 0
  // The words growing in the chat say it better; the line comes back if work goes on after them.
  const open = atWork && !isPostDraft(messages?.at(-1)?.id)
  // Kept across renders, so a step that describes nothing leaves the last words
  // standing, and the faces stay put while the line closes.
  const [held, setHeld] = useState({ crew: '', words: '', faces: [] as ChannelFace[] })
  const crew = fallback ? '' : working.map((agent) => agent.sessionId).join(' ')
  // Working alone, it says what it is doing, and keeps its last words through a
  // step that describes none — its own last words: a crew that changed is
  // another speaker, and its sentence is not theirs to go on saying.
  const previous = crew === held.crew ? held.words : ''
  const words = typingWords(working, fallback, previous, states)
  const faces = atWork ? shown.map(faceOf) : held.faces

  if (crew !== held.crew || words !== held.words) setHeld({ crew, words, faces })
  // Opens after a beat for live channel turns, so an agent that reads the post
  // and has nothing to say never flashes a line; a fallback reflects confirmed work.
  const transitionDelay = open && !fallback ? '550ms' : '0ms'
  const asking = [...agents, ...(fallbackBot ? [fallbackBot] : [])].some(
    (agent) => states.get(agent.sessionId)?.requests?.length,
  )

  const line = (
    <div
      className="t-collapse -mt-3"
      data-open={String(open)}
      style={{ transitionDelay }}
      aria-hidden={!atWork}
    >
      <div className="t-collapse-inner">
        <div
          className="t-panel-slide flex origin-bottom-left items-center gap-2.5 pt-3 pb-1.5 [--panel-translate-y:8px]"
          data-open={String(open)}
          data-fallback={fallback ? 'true' : undefined}
          style={{ transitionDelay }}
          role="status"
          // Named for who is at work rather than for the step, and silent as it
          // changes: the steps pass every few seconds, and the role's own live
          // region would read every one of them over whatever is being read.
          aria-live="off"
          aria-label={typingLabel(faces, words)}
        >
          {/* Its working frames play while the line is open; a closed line runs no timer. */}
          {faces[0] && <ChatIcon faces={faces} title={faces[0].name} size={33} looping={open} />}
          {/* Until the agent says what it is at, the line says it is thinking. */}
          <LoadingText className="min-w-0">{words || t('Thinking…')}</LoadingText>
        </div>
      </div>
    </div>
  )

  return (
    <>
      {line}
      {messages && (
        <ChatWaitingNotices
          {...{ agents, channelId, messages, canReply }}
          waiting={open && !asking}
        />
      )}
    </>
  )
}
