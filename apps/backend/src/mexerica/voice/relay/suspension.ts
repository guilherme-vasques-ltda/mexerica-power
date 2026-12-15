import { sessionSwitchOn } from '@/lib/agent/auto-mode/store'

import { heldByVoice } from './origin'
import { nothingElseHere } from './voice-turn'

/**
 * Why Full Access is not in effect while its switch is on: the conversation is held as started from
 * a live call. For the apps to say so beside the switch, and nothing else: it gives and takes no
 * permission. Absent when the switch is off (there is nothing to resume) or nothing holds it.
 * `waiting` says that work is still running or queued there, so typing now does not yet lift it.
 */
export type VoiceSuspension = { by: 'voice'; waiting: boolean }

export async function voiceSuspension(
  sessionId: string,
  userId: string,
): Promise<VoiceSuspension | undefined> {
  if (!(await sessionSwitchOn(sessionId, userId))) return undefined
  if (!(await heldByVoice(sessionId))) return undefined

  return { by: 'voice', waiting: !(await nothingElseHere({ sessionId, userId })) }
}
