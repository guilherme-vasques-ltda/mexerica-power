import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'

import { VOICE_LIVE_PROVIDERS } from './capabilities'
import { voiceProvider } from './keys'
import { speakWithLiveModel } from './live-preview'
import { callLanguage, previewSentence } from './preview-sentence'
import { settleKeyDoubt } from './provider-socket'
import {
  PREVIEW_MAX_BYTES,
  previewVoice,
  realtimeModelText,
  realtimeOptions,
  realtimeVoiceText,
} from './realtime'

import type { VoiceProvider } from './capabilities'
import type { VoiceRouteDeps } from './routes'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

/** Reads of a provider's live models, and voice previews, one person may ask for per hour. */
export const VOICE_REALTIME_READS_PER_HOUR = 60
const HOUR_MS = 60 * 60 * 1000

/** The most a preview request may carry: a model, a voice and a language tag fit in far less. */
export const PREVIEW_REQUEST_MAX_BYTES = 4 * 1024

/** Counts the bytes that arrive, with or without a Content-Length, and stops at the cap before parsing. */
const previewBodyLimit = bodyLimit({
  maxSize: PREVIEW_REQUEST_MAX_BYTES,
  onError: () => {
    throw new AppError(413, 'payload_too_large', 'The preview request is too large')
  },
})

/**
 * The request's choices. Only a body with nothing in it means the defaults; anything that is not
 * a JSON object is refused, so a broken request never reaches the provider or the person's bill.
 */
async function choices(req: {
  arrayBuffer: () => Promise<ArrayBuffer>
}): Promise<Record<string, unknown>> {
  const bytes = await req.arrayBuffer()

  if (bytes.byteLength === 0) return {}
  const text = new TextDecoder().decode(bytes)
  let value: unknown

  try {
    value = JSON.parse(text)
  } catch {
    value = undefined
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError(400, 'invalid_request', 'The request body is not a JSON object')
  }

  return value as Record<string, unknown>
}

const providerOf = (value: string): VoiceProvider => {
  if (!voiceProvider(value)) throw new AppError(404, 'not_found', 'Unknown voice provider')

  return value
}

/**
 * Live voice: the models and voices of the person's account for live calls, and a voice preview.
 * Mounted behind the voice routes' sign-in, consent and account checks.
 */
export function mountRealtimeRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  settings: MexericaVoiceSettings,
  deps: VoiceRouteDeps,
) {
  const requireEnabled = createMiddleware(async (_c, next) => {
    if (!settings.enabled) throw new AppError(404, 'not_found', 'Voice is not available')
    await next()
  })

  const liveOn = (provider: VoiceProvider) => {
    if (!settings.realtime || !VOICE_LIVE_PROVIDERS.includes(provider)) {
      throw new AppError(404, 'not_found', 'Live calls are not available')
    }
  }

  /** Live calls switched off or a provider without them refuse a preview before its body is read. */
  const requireLive = createMiddleware(async (c, next) => {
    liveOn(providerOf(c.req.param('provider') ?? ''))
    await next()
  })

  /** The live provider's key, only where live calls with it are on; every use is budgeted. */
  const realtimeKey = async (
    userId: string,
    providerName: string,
    bucket: string,
    limit: number,
  ) => {
    const provider = providerOf(providerName)

    liveOn(provider)
    const stored = await deps.store.get(userId, provider)

    if (stored?.status !== 'ok') {
      throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')
    }
    if (!(await deps.store.reserve(`${bucket}:${userId}`, limit, HOUR_MS))) {
      throw new AppError(429, 'voice_calls_limited', 'Too many live call requests; try again later')
    }
    const markInvalid = async (error: unknown) => {
      if ((error as { code?: unknown }).code === 'voice_key_invalid') {
        await deps.store.mark(userId, provider, stored.revision, 'invalid', deps.now())
      }
      throw error
    }

    return { provider, key: deps.sealer.open(stored.secret), markInvalid }
  }

  /** The models of the person's account and the voices they may pick for a live call. */
  app.get('/realtime/:provider/options', requireEnabled, async (c) => {
    const { provider, key, markInvalid } = await realtimeKey(
      c.get('userId'),
      c.req.param('provider'),
      'realtime-read',
      VOICE_REALTIME_READS_PER_HOUR,
    )

    return c.json({
      options: await realtimeOptions(provider, key, deps.upstream).catch(markInvalid),
    })
  })

  /**
   * A short sample of a live voice, billed to the person's key and never kept. With a model it is
   * spoken by that live model, as on a call; an app that sends none gets the speech model's sample.
   */
  app.post(
    '/realtime/:provider/preview',
    requireEnabled,
    requireLive,
    previewBodyLimit,
    async (c) => {
      const body = await choices(c.req)
      const providerName = c.req.param('provider')
      const model = realtimeModelText(body.model)
      const voice = realtimeVoiceText(providerOf(providerName), body.voice)
      const language = callLanguage(body.language)
      const { provider, key, markInvalid } = await realtimeKey(
        c.get('userId'),
        providerName,
        'realtime-read',
        VOICE_REALTIME_READS_PER_HOUR,
      )

      if (model && provider === 'openai') {
        const audio = await speakWithLiveModel(
          deps.openProviderSocket,
          key,
          { model, voice, sentence: previewSentence(language) },
          PREVIEW_MAX_BYTES,
          c.req.raw.signal,
        ).catch((error: unknown) =>
          // A socket failure is not a 401: the key changes state only if the provider's HTTP API,
          // asked now, answers 401 for it. Anything else leaves the key as it is.
          settleKeyDoubt(error, () =>
            realtimeOptions(provider, key, deps.upstream).catch(markInvalid),
          ),
        )

        return c.body(Uint8Array.from(audio), 200, {
          'Content-Type': 'audio/wav',
          'Cache-Control': 'no-store',
        })
      }
      const audio = await previewVoice(
        provider,
        key,
        voice,
        language,
        deps.upstream,
        c.req.raw.signal,
      ).catch(markInvalid)

      return c.body(Uint8Array.from(audio), 200, {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store',
      })
    },
  )
}
