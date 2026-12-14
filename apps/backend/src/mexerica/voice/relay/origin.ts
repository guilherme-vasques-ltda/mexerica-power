import { agentConversations } from '@/lib/agent/db/shared'
import { activeRunForSession } from '@/lib/agent/run-admission'

/**
 * Where a request said in a live call differs from one its owner typed. The server marks the
 * message when the relay sends it: that it was said, through which provider, and whether the
 * provider placed its words in time. No words, audio or personal data. The mark goes with the
 * message, in the queue and in the transcript, so it outlives the call, a restart and any wait;
 * nothing a client sends sets or clears it. It never gives authority: a turn any of whose inputs
 * carries it is a voice turn, and a voice turn never runs in Full Access. No provider proves who
 * spoke, so this holds for every one of them.
 */

export type VoiceOrigin = { provider: string; proven: boolean }

const MARK = 'voice'

export const saidByVoice = <T extends object>(metadata: T, origin: VoiceOrigin) => ({
  ...metadata,
  [MARK]: { provider: origin.provider, proven: origin.proven },
})

/** The mark on a message's metadata, read as stored: only a whole one counts. */
export function voiceOriginOf(metadata: unknown): VoiceOrigin | undefined {
  const mark = (metadata as Record<string, unknown> | null | undefined)?.[MARK] as
    Partial<VoiceOrigin> | undefined

  return typeof mark?.provider === 'string' && typeof mark.proven === 'boolean'
    ? { provider: mark.provider, proven: mark.proven }
    : undefined
}

type VoiceTurn = { streamId: string; proven: boolean }
type Context = { claudeCodePreviewContext?: { voiceTurn?: VoiceTurn } }

/**
 * Settles whether a turn is a voice turn once its inputs are known: the message that started it,
 * what joined from the queue and what was put in. Recorded with the turn's own context, which the
 * next turn replaces, and bound to the run, so it never outlives the turn nor lapses before it.
 */
export async function markVoiceTurn(
  turn: { sessionId: string; teamId: string; turnKey: string; streamId: string | undefined },
  inputs: readonly { metadata?: unknown }[],
) {
  const said = inputs.flatMap((input) => voiceOriginOf(input.metadata) ?? [])

  if (said.length === 0 || !turn.streamId) return
  const voiceTurn: VoiceTurn = { streamId: turn.streamId, proven: said.every((o) => o.proven) }

  await agentConversations().updateOne(
    {
      sessionId: turn.sessionId,
      teamId: turn.teamId,
      'claudeCodePreviewContext.activeTurnKey': turn.turnKey,
    },
    { $set: { 'claudeCodePreviewContext.voiceTurn': voiceTurn } },
  )
}

/** Whether the turn running in this conversation now is a voice turn. */
export async function voiceTurnRunning(sessionId: string): Promise<boolean> {
  const doc = (await agentConversations().findOne(
    { sessionId },
    { projection: { userId: 1, 'claudeCodePreviewContext.voiceTurn': 1 } },
  )) as (Context & { userId: string }) | null
  const turn = doc?.claudeCodePreviewContext?.voiceTurn

  if (!doc || !turn) return false

  return (await activeRunForSession(doc.userId, sessionId))?.streamId === turn.streamId
}
