import { FailureRow } from '../../components/agent/panel/FailureRow'
import { failureText } from '../turn-failure/reason'

import type { AgentTimelineEvent, ChannelAgent } from '../../api'
import type { TimelineRow } from '../../components/channels/ChannelMessages'
import type { FailureReason } from '../turn-failure/reason'

const REASONS: Record<FailureReason, true> = {
  tools: true,
  offline: true,
  auth: true,
  usage: true,
  timeout: true,
  opencode_config: true,
  no_model: true,
  chat_model_incompatible: true,
  project_plugins: true,
  memory: true,
  unknown: true,
}

/** The server's reason code of a failed reply; one this app does not know reads as `unknown`. */
const reasonOf = (code: string | undefined): FailureReason =>
  code && Object.hasOwn(REASONS, code) ? (code as FailureReason) : 'unknown'

/**
 * Why a teammate's Bot did not reply, in the chat it is a guest in (MEP-207). Its run is its
 * owner's, so the chat has only the server's record; one that predates the mark sends none.
 */
export function guestFailureRows(
  events: AgentTimelineEvent[],
  agents: Pick<ChannelAgent, 'sessionId' | 'title'>[],
): TimelineRow[] {
  return events.flatMap((event) => {
    if (event.kind !== 'agent_reply_failed' || !event.guest || !event.agentId) return []
    const name = agents.find((agent) => agent.sessionId === event.agentId)?.title

    return [
      {
        at: Date.parse(event.at) || 0,
        key: `guest-failure-${event.agentId}`,
        node: (
          <div data-guest-failure="">
            <FailureRow>
              {name && <span className="font-medium text-main">{name} · </span>}
              {failureText(reasonOf(event.reason))}
            </FailureRow>
          </div>
        ),
      },
    ]
  })
}
