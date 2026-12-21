import { AppError } from '@/lib/errors'

import type { KeyProvider } from './keys'
import type { VoiceRouteDeps } from './routes'

/** Read-aloud requests one person may send per hour, each billed to their own key. */
export const VOICE_SPEECH_PER_HOUR = 300
const HOUR_MS = 60 * 60 * 1000

export function speechAccess(deps: Pick<VoiceRouteDeps, 'store'>) {
  const workingKey = async <Provider extends KeyProvider>(userId: string, provider: Provider) => {
    const stored = await deps.store.get(userId, provider)

    if (stored?.status !== 'ok')
      throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')

    return { ...stored, provider }
  }
  const quota = async (userId: string) => {
    if (!(await deps.store.reserve(`speech:${userId}`, VOICE_SPEECH_PER_HOUR, HOUR_MS))) {
      throw new AppError(
        429,
        'voice_speech_limited',
        'Too many read-aloud requests; try again later',
      )
    }
  }

  return { workingKey, quota }
}
