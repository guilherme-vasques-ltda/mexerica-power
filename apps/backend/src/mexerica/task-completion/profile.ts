import { updateProfile } from '@/lib/identity/profile'

import {
  preferenceUpdate,
  readTaskCompletionPreference,
  writeTaskCompletionPreference,
} from './account'

export { readTaskCompletionPreference }

export function patchOwnProfile(userId: string, input: unknown) {
  return preferenceUpdate(input)
    ? writeTaskCompletionPreference(userId, input)
    : updateProfile(userId, input)
}
