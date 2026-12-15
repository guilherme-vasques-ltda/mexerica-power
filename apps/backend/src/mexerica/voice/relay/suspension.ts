import { sessionSwitchOn } from '@/lib/agent/auto-mode/store'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { agentConversations } from '@/lib/agent/db/shared'
import { isBergaSession } from '@/mexerica/berga/marker'
import { mayInheritFullAccess } from '@/mexerica/berga/permission-mode'

import { heldByVoice, voiceMarked } from './origin'
import { nothingElseHere } from './voice-turn'

/**
 * Why Full Access is not in effect while its switch is on: the conversation is held as started from
 * a live call. For the apps to say so beside the switch, and nothing else: it gives and takes no
 * permission. Absent when the switch is off (there is nothing to resume) or nothing holds it.
 *
 * `waiting` says that work is still running or queued there. `resume: 'type'` is only there when a
 * new request typed in this conversation by whoever is reading would bring Full Access back: the
 * reader is its owner, the mark is this conversation's own and not one above it, and the mode
 * would then apply here. Without it an app says that it is suspended, and promises nothing.
 */
export type VoiceSuspension = { by: 'voice'; waiting: boolean; resume?: 'type' }

export async function voiceSuspension(
  sessionId: string,
  owner: string,
  reader = owner,
): Promise<VoiceSuspension | undefined> {
  if (!(await sessionSwitchOn(sessionId, owner))) return undefined
  if (!(await heldByVoice(sessionId))) return undefined
  const waiting = !(await nothingElseHere({ sessionId, userId: owner }))
  const typing = reader === owner && (await liftedByTyping(sessionId, owner))

  return { by: 'voice', waiting, ...(typing ? { resume: 'type' as const } : {}) }
}

/** Whether the only thing between this conversation and Full Access is its own mark. */
async function liftedByTyping(sessionId: string, owner: string) {
  const source = (await credentialSourceOf(sessionId))?.sessionId ?? sessionId

  if (await isBergaSession(source)) return false
  if (source === sessionId) return true
  const doc = await agentConversations().findOne(
    { sessionId },
    { projection: { parentSessionId: 1 } },
  )

  // A mark above this one is not lifted by typing here.
  if (!doc?.parentSessionId || (await voiceMarked(doc.parentSessionId, source))) return false

  return mayInheritFullAccess(sessionId, owner, source)
}
