import { voiceConfirmed } from '@/mexerica/voice/relay/berga-delegate-voice'

/**
 * Whether the owner asked for what a leader's tool is about to do: a request they typed, signed
 * in, in this turn, or the one request they confirmed aloud in a live call, inside what they
 * allowed for that call. The second is no owner stamp and leaves none: it holds for that one call
 * of that one tool, and every other tool still asks for the typed request.
 */
export const ownerAsked = (ctx: { ownerRequestId?: string }, tool: string) =>
  Boolean(ctx.ownerRequestId) || voiceConfirmed(tool)
