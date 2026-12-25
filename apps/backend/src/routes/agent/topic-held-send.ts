// A send to a topic with a chosen model is checked before anything is stored (MEP-1539). A client
// that reads `notStored` from the stream is checked once its response is open: the app gives up on a
// response that has not started within seconds, and an agent may take longer than that to start.
// Any other client is refused before its response: the offline outbox takes a 2xx as delivered.
import { AppError, requestLanguage } from '@/lib/errors'
import { topicRuntimeOutdated } from '@/mexerica/bot-topics/model'
import { assertTopicModelReady } from '@/mexerica/bot-topics/preflight'
import { localizedErrorMessage } from '@/mexerica/error-copy'

import { AGENT_STREAM_DONE_EVENT } from './constants'
import { agentStreamErrorFrame } from './errors'
import { appendAgentRunDone, appendAgentRunFrame } from './run-frames'

import type { AgentChatBody, AgentRun } from './types'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Context } from 'hono'

const readsNotStored = (body: AgentChatBody) => body.clientCapabilities?.notStored === true

/** Refuses at once the send of a client that could not be told after its response opened. */
export async function refuseBeforeResponse(
  body: AgentChatBody,
  conversation: AgentConversation | null | undefined,
) {
  if (!readsNotStored(body)) await assertTopicModelReady(conversation)
}

/**
 * The desktop up to 0.180.0 knows neither the refusal of an outdated runtime nor `notStored`, but
 * shows the message of a `box_unavailable` as written (MEP-2017). Its chat drops what follows
 * `\ncontext=`; its /sidechat shows only an error encoded as the app does between its processes.
 */
export function tellOlderDesktop(c: Context, body: AgentChatBody, error: unknown): never {
  if (
    !(error instanceof AppError) ||
    error.code !== topicRuntimeOutdated().code ||
    readsNotStored(body) ||
    !c.req.header('X-Atlas-Client')?.startsWith('nuphos-desktop/')
  )
    throw error
  const { code, status } = error
  const message = localizedErrorMessage(code, error.message, requestLanguage(c))
  const encoded = `__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`

  throw new AppError(status, 'box_unavailable', `${message}\ncontext=${encoded}`)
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
    run.notStored = true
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
