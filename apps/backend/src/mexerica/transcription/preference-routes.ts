// Each person's transcription choice (MEP-944), on /agent/mexerica-transcription/preferences, only
// where the offer names it in `choice`. Seeing it needs only the person's own sign-in.
import { AppError } from '@/lib/errors'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'

import { offeredProviders, preferenceBody, preferenceOf, savePreference } from './preferences'

import type { TranscriptionPreference } from './preferences'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export type PreferenceStore = {
  get: typeof preferenceOf
  save: typeof savePreference
}

const mongoPreferences: PreferenceStore = { get: preferenceOf, save: savePreference }

const view = (preference: TranscriptionPreference) => ({
  preference: { provider: preference.provider, sources: preference.sources },
  providers: offeredProviders(),
})

export function addPreferenceRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  base: string,
  settings: () => Pick<MexericaTranscriptionSettings, 'enabled'>,
  deps: {
    now: () => Date
    deletionPending: (userId: string) => Promise<boolean>
    preferences?: PreferenceStore
  },
) {
  const store = deps.preferences ?? mongoPreferences
  const path = `${base}/preferences`
  const ready = async (userId: string) => {
    if (!settings().enabled) throw new AppError(404, 'not_found', 'Transcription is not available')
    if (await deps.deletionPending(userId)) {
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    }
  }

  app.get(path, requireKeyOwner, async (c) => {
    await ready(c.get('userId'))

    return c.json(view(await store.get(c.get('userId'))))
  })

  app.put(path, requireKeyOwner, async (c) => {
    const userId = c.get('userId')

    await ready(userId)
    const parsed = preferenceBody.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) {
      throw new AppError(422, 'transcription_preference_invalid', 'This choice is not valid')
    }
    if (parsed.data.provider && !offeredProviders().includes(parsed.data.provider)) {
      throw new AppError(422, 'transcription_provider_unavailable', 'This provider is not offered')
    }

    return c.json(view(await store.save(userId, parsed.data, deps.now())))
  })
}
