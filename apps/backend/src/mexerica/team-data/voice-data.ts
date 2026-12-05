// What voice keeps for each person, for the registry: keys, read-aloud choices and counters.
import { deleteAllVoiceKeys } from '../voice/key-store'
import { voicePreferenceCollection } from '../voice/speech-voices'

import type { TeamDataEntry } from './registry'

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
    holds: "Each person's read-aloud model and voice per provider",
    exported: false,
    why: 'A preference of the account, not of the team',
    eraseAccount: (userId) => voicePreferenceCollection().deleteOne({ _id: userId }),
  },
  {
    collection: 'mexerica_voice_counters',
    holds: 'Per-person voice usage counters',
    exported: false,
    why: 'Rate limit state',
    expiresWithin: 'two of its counting windows',
  },
]
