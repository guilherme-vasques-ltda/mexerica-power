// What voice keeps for each person, for the registry: keys, read-aloud choices and counters.
import { db } from '@/lib/db'

import {
  audioChoiceCollection,
  audioUsageCollection,
  eraseAccountAudioTools,
} from '../voice/audio-tools/store'
import { botVoiceCollection, eraseAccountBotVoices } from '../voice/bot-voice-store'
import { deleteAllVoiceKeys } from '../voice/key-store'
import { voicePreferenceCollection } from '../voice/speech-voices'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

/**
 * Takes back a choice (the account's or one of its Bots') a save left after the account's final receipt, when the save stopped
 * between writing it and checking for the deletion request.
 */
export async function sweepErasedVoicePreferences() {
  const receipts = db()
    .collection<{ _id: string }>('mexerica_data_erasures')
    .find({ _id: /^account:/, erasedAt: { $exists: true } }, { projection: { _id: 1 } })
  let erased: string[] = []
  const takeBack = async () => {
    await voicePreferenceCollection().deleteMany({ _id: { $in: erased } })
    await botVoiceCollection().deleteMany({ userId: { $in: erased } })
    await audioChoiceCollection().deleteMany({ userId: { $in: erased } })
    erased = []
  }

  for await (const { _id } of receipts) {
    erased.push(_id.slice('account:'.length))
    if (erased.length === 1000) await takeBack()
  }
  if (erased.length) await takeBack()
}

export const VOICE_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_voice_keys',
    holds: "Each person's sealed voice keys",
    exported: false,
    why: 'A key is a secret, and it belongs to the person, not the team',
    reconnect: () =>
      Promise.resolve([
        {
          category: 'mexerica:voice-keys',
          reason: 'Voice keys are personal secrets and stay with each account on the source server',
          nextAction: 'On another server, each member adds their voice keys again in Settings',
        },
      ]),
    eraseAccount: deleteAllVoiceKeys,
  },
  {
    collection: 'mexerica_voice_preferences',
    holds:
      "Each person's read-aloud model and voice per provider, their acceptance of Google's terms for Gemini calls, what they let the Berga do by voice in one call, and the monthly voice cost cap they set",
    exported: false,
    why: 'A preference of the account, not of the team',
    eraseAccount: (userId) => voicePreferenceCollection().deleteOne({ _id: userId }),
    sweep: sweepErasedVoicePreferences,
  },
  {
    collection: 'mexerica_bot_voice',
    holds: 'How each Bot speaks: whether it speaks, its read-aloud voice and its live conversation',
    exported: false,
    why: "A setting of the Bot's maker, kept apart from the Bot's own record",
    eraseTeam: (teamId) => botVoiceCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: eraseAccountBotVoices,
  },
  {
    collection: 'mexerica_voice_audio_tools',
    holds: "Each person's audio tools per service: which tools, the usage guide and which Bots",
    exported: false,
    why: "A choice of the Bots' maker, made with their own provider key",
    eraseAccount: eraseAccountAudioTools,
    sweep: sweepErasedVoicePreferences,
  },
  {
    collection: 'mexerica_voice_audio_usage',
    holds: "Each Bot's audio tool calls per day, paid by its maker's key",
    exported: false,
    why: 'Usage counters that hold the daily limit',
    eraseTeam: (teamId) => audioUsageCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => audioUsageCollection().deleteMany({ payerUserId: userId }),
    expiresWithin: '90 days',
  },
  {
    collection: 'mexerica_voice_counters',
    holds: 'Per-person voice usage counters',
    exported: false,
    why: 'Rate limit state',
    expiresWithin: 'two of its counting windows',
  },
]
