import {
  connectionPolicies,
  connectionPoliciesUnavailable,
} from '../../src/mexerica/connection-policy-contract'
import { parseChatConnectAnswered } from '../../src/mexerica/chat-connect/contract'
import { call } from '../atlas/client'

import type { ChatConnectAnswer } from '../../src/mexerica/chat-connect/contract'
import type { ConnectionPolicyChange } from '../../src/mexerica/connection-policy-contract'

const botPath = (teamId: string, botId: string) =>
  `/connection-policies/${encodeURIComponent(teamId)}/bots/${encodeURIComponent(botId)}/connections`

export async function readConnectionPolicies(teamId: string, botId: string) {
  try {
    return connectionPolicies(await call('GET', botPath(teamId, botId)))
  } catch (err) {
    if (connectionPoliciesUnavailable(err)) return null
    throw err
  }
}

export async function writeConnectionPolicy(
  teamId: string,
  change: ConnectionPolicyChange,
): Promise<void> {
  await call(
    'PUT',
    `${botPath(teamId, change.botId)}/${encodeURIComponent(change.connection)}`,
    change.write,
    { retry: false },
  )
}

/** Answers a Mexerica Plugins card: the server checks every fact, then tells the bot itself. */
export async function answerChatConnect(teamId: string, answer: ChatConnectAnswer) {
  return parseChatConnectAnswered(
    await call('POST', `/connection-policies/${encodeURIComponent(teamId)}/chat-answer`, answer, {
      retry: false,
    }),
  )
}
