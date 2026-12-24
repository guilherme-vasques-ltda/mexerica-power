// A send to a topic with a chosen model is checked before anything is stored (MEP-1539). A client
// that reads `notStored` from the stream is checked once its response is open: the app gives up on a
// response that has not started within seconds, and an agent may take longer than that to start.
// Any other client is refused before its response: the offline outbox takes a 2xx as delivered.
import { AppError } from '@/lib/errors'
import { AGENT_STREAM_DONE_EVENT } from '@/routes/agent/constants'
import { agentStreamErrorFrame } from '@/routes/agent/errors'
import { appendAgentRunDone, appendAgentRunFrame } from '@/routes/agent/run-frames'

import { assertTopicModelReady } from './preflight'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AgentChatBody, AgentRun } from '@/routes/agent/types'

const readsNotStored = (body: AgentChatBody) => body.clientCapabilities?.notStored === true

/** Refuses at once the send of a client that could not be told after its response opened. */
export async function refuseBeforeResponse(
  body: AgentChatBody,
  conversation: AgentConversation | null | undefined,
) {
  if (!readsNotStored(body)) await assertTopicModelReady(conversation)
}

/** The topic a send has to be checked against once its response is open. */
export const heldTopic = (
  body: AgentChatBody,
  conversation: AgentConversation | null | undefined,
) => (readsNotStored(body) && conversation?.botTopicModel ? { topic: conversation } : {})

/** False once the run has been told that its send was refused or stopped. */
export async function topicSendMayGo(run: AgentRun, conversation: AgentConversation) {
  const { signal } = run.abortController
  const tell = (frame: object) => {
    appendAgentRunFrame(run, `data: ${JSON.stringify({ ...frame, notStored: true })}\n\n`)
  }

  try {
    await assertTopicModelReady(conversation, signal)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    tell(agentStreamErrorFrame(error, run.trace))
    appendAgentRunDone(run)

    return false
  }
  if (!signal.aborted) return true
  // Stopped: a done frame, not an error one, so no client sends it again.
  tell({ type: AGENT_STREAM_DONE_EVENT })

  return false
}
