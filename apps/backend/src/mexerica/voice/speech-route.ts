import { randomUUID } from 'node:crypto'

import { bodyLimit } from 'hono/body-limit'

import { AppError } from '@/lib/errors'

import { ACCOUNT_VOICE_PROVIDERS } from './account-voices'
import {
  areaConflict,
  areaRevision,
  invalidArea,
  onlyFields,
  sentCloudRead,
} from './bot-voice-areas'
import { scopedVoiceBot } from './bot-voice-routes'
import { botReadReserve, viewVoiceArea } from './bot-voice-store'
import { callLanguage, previewSentence } from './preview-sentence'
import { PREVIEW_MAX_BYTES } from './realtime'
import { indicateReserve, meteredVoiceUpstream, runReserveOperation } from './reserve-operation'
import { checkReserveVoice } from './reserve-preferences'
import { SPEECH_MAX_AUDIO_BYTES, speechText, synthesize } from './speech'
import { speechChoiceFor } from './speech-voices'
import { operationReserveRevision, reserveFailed } from './voice-reserve'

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
  const quota = async (userId: string) => {
    if (!(await deps.store.reserve(`speech:${userId}`, VOICE_SPEECH_PER_HOUR, HOUR_MS))) {
      throw new AppError(
        429,
        'voice_speech_limited',
        'Too many read-aloud requests; try again later',
      )
    }
  }
  const run = async (
    stored: StoredVoiceKey & { provider: VoiceProvider },
    text: string,
    choice: SpeechChoice,
    signal: AbortSignal,
    options?: { limit?: number; bot?: OwnedBot; reserve?: () => Promise<void> },
  ) => {
    let accepted = false
    let audio: Awaited<ReturnType<typeof synthesize>> | undefined
    const { provider, userId } = stored
    const key = deps.sealer.open(stored.secret)
    const requestId = randomUUID()
    const upstream = meteredVoiceUpstream(deps.upstream, () => {
      accepted = true
    })
    const checkKey = async () => {
      if ((await workingKey(userId, provider)).revision !== stored.revision)
        throw new AppError(409, 'voice_key_missing', 'The voice key changed; try again')
      signal.throwIfAborted()
    }

    await options?.reserve?.()
    await checkKey()
    const at = deps.now()

    try {
      audio = await synthesize(
        provider,
        key,
        text,
        upstream,
        signal,
        options?.limit ?? SPEECH_MAX_AUDIO_BYTES,
        choice,
      ).catch(route.markIfRefused(stored))

      await checkKey().catch(async (error: unknown) => {
        if (audio?.body instanceof ReadableStream) await audio.body.cancel().catch(() => {})
        throw error
      })
      return audio
    } finally {
      if (accepted)
        void deps.meterVoice?.({
          requestId,
          service: 'voice-speech',
          provider,
          model: choice.model,
          payerUserId: userId,
          ...(options?.bot ? { teamId: options.bot.teamId, botId: options.bot.botId } : {}),
          units: { chars: text.length, ...audio?.usage },
          ok: Boolean(audio),
          at,
        })
    }
  }
  const checkAccount = async (
    stored: StoredVoiceKey & { provider: VoiceProvider },
    choice: SpeechChoice,
  ) => {
    const { userId, provider } = stored
    const voice = await checkReserveVoice(
      route.account,
      userId,
      { provider, voice: choice.voice },
      true,
    )

    if (ACCOUNT_VOICE_PROVIDERS.includes(provider)) {
      if ((await workingKey(userId, provider)).revision !== stored.revision)
        throw new AppError(409, 'voice_key_missing', 'The voice key changed; try again')
    }
    if (await deps.deletionPending(userId))
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')

    return { ...choice, voice }
  }
  const optedRead = async (
    c: Context<AuthedEnv>,
    stored: StoredVoiceKey & { provider: VoiceProvider },
    text: string,
    choice: SpeechChoice,
    requested: string | undefined,
    scope?: { bot: OwnedBot; revision: string },
  ) => {
    await quota(stored.userId)
    if (requested) deps.sealer.open(stored.secret)

    const botArea = async () => {
      if (!scope) return null
      const owner = await scopedVoiceBot(c, scope.bot.botId, deps.ownedBot)

      if (!owner) throw new AppError(404, 'not_found', 'Bot not found')
      const profile = await deps.bots.profile(owner)
      const view = viewVoiceArea(profile, 'readAloud')

      if (view.revision !== scope.revision) throw areaConflict()

      return { profile, revision: view.revision }
    }
    const { value: audio, usedReserve } = await runReserveOperation(
      c,
      deps,
      {
        area: 'readAloud',
        primary: stored.provider,
        revision: requested,
        offer: () => route.offer()?.reserve,
        costOn: settings.cost === true,
        saved: async () => {
          if (!scope)
            return (await deps.reservePreferences?.read(stored.userId, 'readAloud')) ?? null
          const current = await botArea()
          const view = botReadReserve(current?.profile ?? null, route.offer()?.reserve)
          const saved = current?.profile?.readAloud?.reserve

          return current && saved && view?.active
            ? { revision: current.revision, value: saved.entry }
            : null
        },
      },
      async (signal) => {
        const picked = scope || requested ? await checkAccount(stored, choice) : choice

        if (scope) await botArea()

        return run(stored, text, picked, signal, { bot: scope?.bot })
      },
      async (picked, signal, confirm) => {
        await checkAccount(stored, choice)
        const next = await workingKey(stored.userId, picked.provider)

        await checkAccount(next, picked)
        await quota(stored.userId)

        return run(next, text, picked, signal, {
          bot: scope?.bot,
          reserve: async () => {
            if ((await workingKey(stored.userId, stored.provider)).revision !== stored.revision)
              throw reserveFailed()
            if ((await workingKey(stored.userId, next.provider)).revision !== next.revision)
              throw reserveFailed()
            await confirm()
          },
        })
      },
    )

    if (usedReserve) indicateReserve(c)

    return c.body(audio.body, 200, { 'Content-Type': audio.type, 'Cache-Control': 'no-store' })
  }

  app.post('/speech', async (c) => {
    const voice = available()
    const userId = c.get('userId')
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const revision = operationReserveRevision(
      typeof body?.reserveVersion === 'number' ? body.reserveVersion : undefined,
      body?.reserveRevision,
    )

    if (body && Object.hasOwn(body, 'botId')) {
      onlyFields(body, ['botId', 'text', 'ifRevision', 'reserveVersion', 'reserveRevision'])
      if (!voice.botVoiceAreas) throw new AppError(404, 'not_found', 'Bot voice is not available')
      if (typeof body.botId !== 'string') throw invalidArea()
      const bot = await scopedVoiceBot(c, body.botId, deps.ownedBot)

      if (!bot) throw new AppError(404, 'not_found', 'Bot not found')
      const view = viewVoiceArea(await deps.bots.profile(bot), 'readAloud')

      if (body.ifRevision !== undefined && areaRevision(body.ifRevision) !== view.revision)
        throw areaConflict()
      const { choice, enabled } = view.value

      if (!enabled || !choice || choice.provider === 'device')
        throw new AppError(
          422,
          'voice_choice_invalid',
          'The Bot does not use a read-aloud provider',
        )
      const picked = sentCloudRead(choice, voice)
      const text = speechText(body.text)

      return optedRead(c, await workingKey(userId, picked.provider), text, picked, revision, {
        bot,
        revision: view.revision,
      })
    }
    const provider = route.providerOf(typeof body?.provider === 'string' ? body.provider : '')

    if (!voice.tts.includes(provider))
      throw new AppError(404, 'not_found', 'Read aloud is not available')
    const text = speechText(body?.text)
    const stored = await workingKey(userId, provider)
    const choice = await speechChoiceFor(deps.choices, userId, provider, body)

    if (!revision && !choice.voice && ACCOUNT_VOICE_PROVIDERS.includes(provider)) {
      const first = (await route.account(userId, provider))[0]

      if (!first) throw new AppError(422, 'voice_voice_unavailable', 'The account has no voices')
      choice.voice = first.id
    }

    return optedRead(c, stored, text, choice, revision)
  })
  app.post('/speech/preview', previewLimit, async (c) => {
    const voice = available()

    if (!voice.botVoiceAreas && !voice.reserve?.readAloud)
      throw new AppError(404, 'not_found', 'Voice preview is not available')
    const body = onlyFields(await c.req.json().catch(() => null), ['choice', 'language'])
    const picked = sentCloudRead(body.choice, voice)
    const text = previewSentence(callLanguage(body.language))
    const stored = await workingKey(c.get('userId'), picked.provider)

    await quota(stored.userId)
    await checkAccount(stored, picked)
    const audio = await run(stored, text, picked, c.req.raw.signal, { limit: PREVIEW_MAX_BYTES })

    return c.body(audio.body, 200, { 'Content-Type': audio.type, 'Cache-Control': 'no-store' })
  })
}
