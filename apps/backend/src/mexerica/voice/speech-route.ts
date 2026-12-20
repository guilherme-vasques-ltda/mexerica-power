import { randomUUID } from 'node:crypto'

import { bodyLimit } from 'hono/body-limit'

import { AppError } from '@/lib/errors'

import { ACCOUNT_VOICE_PROVIDERS } from './account-voices'
import { areaConflict, invalidArea, onlyFields, sentCloudRead } from './bot-voice-areas'
import { scopedVoiceBot } from './bot-voice-routes'
import { viewVoiceArea } from './bot-voice-store'
import { callLanguage, previewSentence } from './preview-sentence'
import { PREVIEW_MAX_BYTES } from './realtime'
import { SPEECH_MAX_AUDIO_BYTES, speechText, synthesize } from './speech'
import { speechChoiceFor } from './speech-voices'

import type { AccountVoices } from './account-voices'
import type { VoiceCapabilities, VoiceProvider } from './capabilities'
import type { StoredVoiceKey } from './keys'
import type { VoiceApp, VoiceRouteDeps } from './routes'
import type { SpeechChoice } from './speech-voices'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { Context } from 'hono'

/** Read-aloud requests one person may send per hour, each billed to their own key. */
export const VOICE_SPEECH_PER_HOUR = 300
const HOUR_MS = 60 * 60 * 1000

const previewLimit = bodyLimit({
  maxSize: 4 * 1024,
  onError: () => {
    throw new AppError(413, 'payload_too_large', 'The preview request is too large')
  },
})

/**
 * Reads text aloud with the person's own key; the audio is handed straight back, never kept. A
 * provider read with the person's own voices and nothing picked yet reads with their first one.
 */
export function mountSpeechRoute(
  app: VoiceApp,
  settings: MexericaVoiceSettings,
  deps: VoiceRouteDeps,
  route: {
    offer: () => VoiceCapabilities | undefined
    providerOf: (value: string) => VoiceProvider
    account: AccountVoices
    markIfRefused: (stored: StoredVoiceKey) => (error: unknown) => Promise<never>
  },
) {
  const available = () => {
    const voice = route.offer()

    if (!settings.enabled || !settings.tts || !voice)
      throw new AppError(404, 'not_found', 'Read aloud is not available')

    return voice
  }
  const workingKey = async (userId: string, provider: VoiceProvider) => {
    const stored = await deps.store.get(userId, provider)

    if (stored?.status !== 'ok')
      throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')

    return { ...stored, provider }
  }
  const run = async (
    c: Context<AuthedEnv>,
    stored: StoredVoiceKey & { provider: VoiceProvider },
    text: string,
    choice: SpeechChoice,
    options?: { limit?: number; bot?: OwnedBot; ifRevision?: string; checkAccount?: true },
  ) => {
    const { provider, userId } = stored

    if (!(await deps.store.reserve(`speech:${userId}`, VOICE_SPEECH_PER_HOUR, HOUR_MS))) {
      throw new AppError(
        429,
        'voice_speech_limited',
        'Too many read-aloud requests; try again later',
      )
    }
    if (options?.checkAccount && ACCOUNT_VOICE_PROVIDERS.includes(provider)) {
      if (!(await route.account(userId, provider)).some((voice) => voice.id === choice.voice))
        throw new AppError(422, 'voice_choice_invalid', 'This voice is not in your account')
      if ((await workingKey(userId, provider)).revision !== stored.revision)
        throw new AppError(409, 'voice_key_missing', 'The voice key changed; try again')
    }
    if (options?.checkAccount && (await deps.deletionPending(userId)))
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    if (options?.bot) {
      const bot = await scopedVoiceBot(c, options.bot.botId, deps.ownedBot)

      if (!bot) throw new AppError(404, 'not_found', 'Bot not found')
      const current = viewVoiceArea(await deps.bots.profile(bot), 'readAloud')

      if (current.revision !== options.ifRevision) throw areaConflict()
    }
    const audio = await synthesize(
      provider,
      deps.sealer.open(stored.secret),
      text,
      deps.upstream,
      c.req.raw.signal,
      options?.limit ?? SPEECH_MAX_AUDIO_BYTES,
      choice,
    ).catch(route.markIfRefused(stored))

    void deps.meterVoice?.({
      requestId: randomUUID(),
      service: 'voice-speech',
      provider,
      model: choice.model,
      payerUserId: userId,
      ...(options?.bot ? { teamId: options.bot.teamId, botId: options.bot.botId } : {}),
      units: { chars: text.length },
      at: deps.now(),
    })

    return c.body(audio.body, 200, { 'Content-Type': audio.type, 'Cache-Control': 'no-store' })
  }

  app.post('/speech', async (c) => {
    const voice = available()
    const userId = c.get('userId')
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

    if (body && Object.hasOwn(body, 'botId')) {
      onlyFields(body, ['botId', 'text'])
      if (!voice.botVoiceAreas) throw new AppError(404, 'not_found', 'Bot voice is not available')
      if (typeof body.botId !== 'string') throw invalidArea()
      const bot = await scopedVoiceBot(c, body.botId, deps.ownedBot)

      if (!bot) throw new AppError(404, 'not_found', 'Bot not found')
      const view = viewVoiceArea(await deps.bots.profile(bot), 'readAloud')
      const { choice, enabled } = view.value

      if (!enabled || !choice || choice.provider === 'device')
        throw new AppError(
          422,
          'voice_choice_invalid',
          'The Bot does not use a read-aloud provider',
        )
      const picked = sentCloudRead(choice, voice)
      const text = speechText(body.text)

      return run(c, await workingKey(userId, picked.provider), text, picked, {
        bot,
        ifRevision: view.revision,
        checkAccount: true,
      })
    }
    const provider = route.providerOf(typeof body?.provider === 'string' ? body.provider : '')

    if (!voice.tts.includes(provider))
      throw new AppError(404, 'not_found', 'Read aloud is not available')
    const text = speechText(body?.text)
    const stored = await workingKey(userId, provider)
    const choice = await speechChoiceFor(deps.choices, userId, provider, body)

    if (!choice.voice && ACCOUNT_VOICE_PROVIDERS.includes(provider)) {
      const first = (await route.account(userId, provider))[0]

      if (!first) throw new AppError(422, 'voice_voice_unavailable', 'The account has no voices')
      choice.voice = first.id
    }

    return run(c, stored, text, choice)
  })
  app.post('/speech/preview', previewLimit, async (c) => {
    const voice = available()

    if (!voice.botVoiceAreas) throw new AppError(404, 'not_found', 'Bot voice is not available')
    const body = onlyFields(await c.req.json().catch(() => null), ['choice', 'language'])
    const picked = sentCloudRead(body.choice, voice)
    const text = previewSentence(callLanguage(body.language))
    const stored = await workingKey(c.get('userId'), picked.provider)

    return run(c, stored, text, picked, { limit: PREVIEW_MAX_BYTES, checkAccount: true })
  })
}
