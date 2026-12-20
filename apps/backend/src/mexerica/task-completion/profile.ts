import { updateProfile } from '@/lib/identity/profile'

import {
  preferenceUpdate,
  readTaskCompletionPreference,
  writeTaskCompletionPreference,
} from './account'

export function ownTaskPreference(userId: string, capability: string | undefined) {
  return capability === 'true' ? readTaskCompletionPreference(userId) : Promise.resolve({})
}

export function patchOwnProfile(userId: string, input: unknown) {
  return preferenceUpdate(input)
    ? writeTaskCompletionPreference(userId, input)
    : updateProfile(userId, input)
}
