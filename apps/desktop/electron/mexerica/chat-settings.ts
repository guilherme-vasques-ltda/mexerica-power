import {
  NO_CHAT_SETTINGS,
  parseChatSettingsCapabilities,
  parseSettingProposal,
} from '../../src/mexerica/chat-settings/contract.ts'
import { callJson } from '../agent/http.ts'

import type {
  ChatSettingsCapabilities,
  ChatSettingsDecision,
} from '../../src/mexerica/chat-settings/contract.ts'

const proposalPath = (id: string, rest = '') =>
  `/mexerica-settings/proposals/${encodeURIComponent(id)}${rest}`

/** What the server announces; an old server, a flag turned off or any failure turns the card off. */
export async function readChatSettingsCapabilities(): Promise<ChatSettingsCapabilities> {
  try {
    return parseChatSettingsCapabilities(await callJson('GET', '/mexerica-settings/capabilities'))
  } catch {
    return NO_CHAT_SETTINGS
  }
}

export async function readSettingProposal(id: string) {
  return parseSettingProposal(await callJson('GET', proposalPath(id)))
}

/** The person's decision on the card: the server runs an authorized change with their session. */
export async function decideSettingProposal(
  id: string,
  decision: 'approve' | 'refuse',
  card: ChatSettingsDecision,
) {
  return parseSettingProposal(
    await callJson('POST', proposalPath(id, `/${decision}`), {
      sessionId: card.sessionId,
      requestId: card.requestId,
    }),
  )
}

/** The settings card's IPC channels, spread into the chat card's (chat-connect-channels.ts). */
export const chatSettingsChannels = {
  'mexerica:chatSettingsCapabilities': () => readChatSettingsCapabilities(),
  'mexerica:settingProposal': (_e: unknown, id: string) => readSettingProposal(id),
  'mexerica:decideSettingProposal': (
    _e: unknown,
    id: string,
    decision: 'approve' | 'refuse',
    card: ChatSettingsDecision,
  ) => {
    if (decision !== 'approve' && decision !== 'refuse') throw new Error('Unknown decision')

    return decideSettingProposal(id, decision, card)
  },
}
