import { RELAY_RATE } from './protocol'
import { geminiOperatorInstructions, instructions } from './requests'
import { startGeminiLive } from './upstream/gemini-live'

import type { OpenProviderSocket } from '../provider-socket'
import type { CallTicket } from './limits'
import type { UpstreamListener } from './upstream/types'

export type GeminiCallOptions = {
  ticket: CallTicket
  key: string
  who: string[]
  open: OpenProviderSocket | undefined
  onEvent: UpstreamListener
  signal: AbortSignal
}

/** Gemini Live for one call, with its functions only when the person let it reach their Bot. */
export const startGeminiCall = ({ ticket, who, ...session }: GeminiCallOptions) =>
  startGeminiLive({
    ...session,
    model: ticket.model,
    voice: ticket.voice,
    languageCode: ticket.language,
    inputRate: RELAY_RATE,
    instruction: ticket.bot
      ? geminiOperatorInstructions(ticket.language, who, ticket.places)
      : instructions(ticket.language),
    functions: ticket.bot,
    places: ticket.places,
  })
