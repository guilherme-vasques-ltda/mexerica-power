import { queryClient } from '../../../lib/query/client'
import { geminiTermsStep } from '../relay-contract'
import { voiceKey } from '../use-voice'

import { createCallAsk } from './call-ask'

/** Whether this account accepted Google's terms for Gemini calls, as the server keeps it. */
export const geminiTermsKey = (userId: string) => [...voiceKey(userId), 'gemini-terms'] as const

/** A Gemini call waiting for the person to accept the terms the server announced. */
const termsAsk = createCallAsk()

/**
 * Places the call now when the terms are accepted; else asks first, with the server's version.
 * Terms newer than the text this app shows are never accepted here: the person updates the app.
 */
export async function callWithGeminiTerms(
  sessionId: string,
  call: () => void,
  upgrade: () => void,
) {
  const terms = await window.api.mexericaGeminiTerms()
  const step = geminiTermsStep(terms)

  if (step === 'upgrade') upgrade()
  else if (step === 'call') call()
  else termsAsk.set({ sessionId, version: terms.version, call })
}

export async function acceptGeminiTerms(userId: string, version: number) {
  const terms = await window.api.mexericaAcceptGeminiTerms(version)

  queryClient.setQueryData(geminiTermsKey(userId), terms)

  return terms
}

export const closeGeminiTermsAsk = termsAsk.close
export const useGeminiTermsAsk = termsAsk.use
