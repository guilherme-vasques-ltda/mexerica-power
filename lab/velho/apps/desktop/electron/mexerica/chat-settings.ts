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

const LOCALE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/u

/** The card's path; the app's language goes along so the server answers in it. */
const proposalPath = (id: string, rest = '', locale?: string) =>
  `/mexerica-settings/proposals/${encodeURIComponent(id)}${rest}${
    locale && LOCALE.test(locale) ? `?locale=${encodeURIComponent(locale)}` : ''
  }`

/** What the server announces; an old server, a flag turned off or any failure turns the card off. */
export async function readChatSettingsCapabilities(): Promise<ChatSettingsCapabilities> {
  try {
    return parseChatSettingsCapabilities(await callJson('GET', '/mexerica-settings/capabilities'))
  } catch {
    return NO_CHAT_SETTINGS
  }
}

export async function readSettingProposal(id: string, locale?: string) {
  return parseSettingProposal(await callJson('GET', proposalPath(id, '', locale)))
}

/** The person's decision on the card: the server runs an authorized change with their session. */
export async function decideSettingProposal(
  id: string,
  decision: 'approve' | 'refuse',
  card: ChatSettingsDecision,
  locale?: string,
) {
  return parseSettingProposal(
    await callJson('POST', proposalPath(id, `/${decision}`, locale), {
      sessionId: card.sessionId,
      requestId: card.requestId,
    }),
  )
}

/** The settings card's IPC channels, spread into the chat card's (chat-connect-channels.ts). */
export const chatSettingsChannels = {
  'mexerica:chatSettingsCapabilities': () => readChatSettingsCapabilities(),
  'mexerica:settingProposal': (_e: unknown, id: string, locale?: string) =>
    readSettingProposal(id, locale),
  'mexerica:decideSettingProposal': (
    _e: unknown,
    id: string,
    decision: 'approve' | 'refuse',
    card: ChatSettingsDecision,
    locale?: string,
  ) => {
    if (decision !== 'approve' && decision !== 'refuse') throw new Error('Unknown decision')

    return decideSettingProposal(id, decision, card, locale)
  },
}
