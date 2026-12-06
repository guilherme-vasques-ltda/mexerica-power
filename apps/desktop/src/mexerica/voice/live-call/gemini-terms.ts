import { useSyncExternalStore } from 'react'

import { queryClient } from '../../../lib/query/client'
import { voiceKey } from '../use-voice'

/** Whether this account accepted Google's terms for Gemini calls, as the server keeps it. */
export const geminiTermsKey = (userId: string) => [...voiceKey(userId), 'gemini-terms'] as const

/** A Gemini call waiting for the person to accept the terms the server announced. */
export type TermsAsk = { sessionId: string; version: number; call: () => void }

let asking: TermsAsk | null = null
const listeners = new Set<() => void>()
const set = (next: TermsAsk | null) => {
  asking = next
  for (const listener of listeners) listener()
}

/** Places the call now when the terms are accepted; else asks first, with the server's version. */
export async function callWithGeminiTerms(sessionId: string, call: () => void) {
  const terms = await window.api.mexericaGeminiTerms()

  if (terms.accepted) call()
  else set({ sessionId, version: terms.version, call })
}

export async function acceptGeminiTerms(userId: string, version: number) {
  const terms = await window.api.mexericaAcceptGeminiTerms(version)

  queryClient.setQueryData(geminiTermsKey(userId), terms)

  return terms
}

export const closeGeminiTermsAsk = () => set(null)

export function useGeminiTermsAsk(): TermsAsk | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    () => asking,
    () => null,
  )
}
