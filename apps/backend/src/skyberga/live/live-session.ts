// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  isLiveConfig,
  isLiveErrorFor,
  isSkybergaGrant,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import type {
  LiveConfig,
  LiveError,
  LiveProvider,
  SkybergaGrant,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import { read } from '@/mexerica/skyberga/jev-request'

type Fetch = (url: string, init: RequestInit) => Promise<Response>

type Options = {
  enabled: () => boolean
  key: (provider: LiveProvider) => string | undefined
  authorize: (
    grant: SkybergaGrant,
    config: LiveConfig,
    claim: boolean,
    streamId: string,
  ) => Promise<boolean>
  fetch?: Fetch
}
const reply = (
  body: { error: LiveError } | { provider: LiveProvider; token: string },
  status: number,
) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

async function mint(provider: LiveProvider, key: string, send: Fetch, signal: AbortSignal) {
  const gemini = provider === 'gemini_live'
  const now = Date.now()
  const response = await send(
    gemini
      ? 'https://generativelanguage.googleapis.com/v1beta/auth_tokens'
      : 'https://api.openai.com/v1/realtime/client_secrets',
    {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        'content-type': 'application/json',
        ...(gemini ? { 'x-goog-api-key': key } : { authorization: 'Bearer ' + key }),
      },
      body: JSON.stringify(
        gemini
          ? {
              uses: 1,
              newSessionExpireTime: new Date(now + 60_000).toISOString(),
              expireTime: new Date(now + 6 * 60_000).toISOString(),
              bidiGenerateContentSetup: {
                model: 'models/gemini-4-live',
                generationConfig: { responseModalities: ['AUDIO'] },
              },
            }
          : {
              expires_after: { anchor: 'created_at', seconds: 60 },
              session: { type: 'realtime', model: 'gpt-realtime-2.1' },
            },
      ),
    },
  )

  if (!response.ok) return null
  const body = (await response.json()) as { name?: unknown; value?: unknown } | null
  const token = gemini ? body?.name : body?.value

  return typeof token === 'string' && /^[A-Za-z0-9_./~+\-=]{1,2048}$/.test(token) ? token : null
}

/** Mints a temporary credential for a live desktop grant. The gateway never receives media. */
export function createLiveSessionHandler(options: Options) {
  return async (request: Request): Promise<Response> => {
    if (!options.enabled()) return reply({ error: 'live_policy_denied' }, 404)
    const input = (await read(request).catch(() => null)) as {
      streamId?: unknown
      grant?: unknown
      config?: unknown
    } | null

    if (
      !input ||
      Object.keys(input).length !== 3 ||
      typeof input.streamId !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(input.streamId) ||
      !isSkybergaGrant(input.grant) ||
      !isLiveConfig(input.config) ||
      input.config.credentialSource !== 'cloud'
    )
      return reply({ error: 'live_policy_denied' }, 400)
    const { grant, config, streamId } = input
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6000)])
    const disconnected = `${config.provider}_disconnected` as const

    try {
      if (!(await options.authorize(grant, config, true, streamId)) || signal.aborted)
        return reply({ error: 'live_consent_revoked' }, 403)
      const key = options.key(config.provider)

      if (!key) return reply({ error: disconnected }, 503)
      const token = await mint(config.provider, key, options.fetch ?? fetch, signal)

      if (
        !options.enabled() ||
        !(await options.authorize(grant, config, false, streamId)) ||
        signal.aborted
      )
        return reply({ error: 'live_consent_revoked' }, 403)
      if (!token) return reply({ error: disconnected }, 503)

      return reply({ provider: config.provider, token }, 200)
    } catch {
      return reply(
        { error: isLiveErrorFor(config, disconnected) ? disconnected : 'live_comm_error' },
        503,
      )
    }
  }
}
