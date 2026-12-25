import { queryClient } from '../../../lib/query/client'
import { geminiBotStep } from '../relay-contract'
import { voiceKey } from '../use-voice'

import { createCallAsk } from './call-ask'

import type { GeminiBotChoice } from '../relay-contract'

/** Whether this account lets Gemini calls reach its Bot, as the server keeps it. */
export const geminiBotKey = (userId: string) => [...voiceKey(userId), 'gemini-bot'] as const

/** A Gemini call waiting for the person to say whether it may reach their Bot. */
const botAsk = createCallAsk()

/**
 * Places the call now when the person already chose, or when this server or this app has no such
 * choice: the call then only talks, as it always did. Else asks first. A failure reading the
 * choice never holds the call back, and never counts as a yes.
 */
export async function callWithGeminiBot(sessionId: string, call: () => void) {
  const choice = await window.api.mexericaGeminiBot().catch(() => null)

  if (choice && geminiBotStep(choice) === 'ask')
    botAsk.set({ sessionId, version: choice.version, call })
  else call()
}

export async function chooseGeminiBot(userId: string, version: number, allowed: boolean) {
  const choice: GeminiBotChoice = await window.api.mexericaChooseGeminiBot(version, allowed)

  queryClient.setQueryData(geminiBotKey(userId), choice)

  return choice
}

export const closeGeminiBotAsk = botAsk.close
export const useGeminiBotAsk = botAsk.use
