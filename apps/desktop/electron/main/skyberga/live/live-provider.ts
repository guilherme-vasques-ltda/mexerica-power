// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isLiveConfig, isLiveErrorFor } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { connectGemini, geminiClientToken } from './gemini-live.ts'
import { connectOpenAI, openaiClientSecret } from './openai-realtime.ts'
import { asObject, LiveFault } from './live-transport.ts'
import type { Connect, SocketFactory } from './live-transport.ts'

export const liveAccounts = {
  gemini_live: 'SKYBERGA_GEMINI_LIVE_API_KEY',
  openai_realtime: 'SKYBERGA_OPENAI_REALTIME_API_KEY',
} as const
export const validLiveKey = (key: unknown): key is string =>
  typeof key === 'string' && /^[A-Za-z0-9_./~+\-=]{1,2048}$/.test(key)

type Options = {
  cloud(config: LiveConfig, signal: AbortSignal): Promise<Response>
  key(account: string): Promise<string | null>
  socket?: SocketFactory
  fetch?: typeof fetch
}
export function createLiveProvider(options: Options): Connect {
  return async (config, signal, events) => {
    if (!isLiveConfig(config) || signal.aborted) throw new LiveFault('live_policy_denied')
    const disconnected = `${config.provider}_disconnected` as const
    let token: unknown

    try {
      if (config.credentialSource === 'cloud') {
        const response = await options.cloud(config, signal)
        const body = asObject(await response.json())

        if (!response.ok)
          throw new LiveFault(isLiveErrorFor(config, body.error) ? body.error : disconnected)
        if (body.provider !== config.provider) throw new LiveFault(disconnected)
        token = body.token
      } else {
        const key = await options.key(liveAccounts[config.provider])

        if (signal.aborted) throw new LiveFault(disconnected)
        if (!key) throw new LiveFault(`${config.provider}_missing_key`)
        if (!validLiveKey(key)) throw new LiveFault(`${config.provider}_invalid_key`)
        if (config.provider === 'gemini_live') {
          const grant = await geminiClientToken(key, signal, options.fetch)

          if (grant.invalid) throw new LiveFault('gemini_live_invalid_key')
          token = grant.token
        } else {
          const grant = await openaiClientSecret(key, signal, options.fetch)

          if (grant.status === 401 || grant.status === 403)
            throw new LiveFault('openai_realtime_invalid_key')
          token = grant.token
        }
      }
      if (signal.aborted || !validLiveKey(token)) throw new LiveFault(disconnected)

      return await (config.provider === 'gemini_live' ? connectGemini : connectOpenAI)(
        config,
        token,
        signal,
        events,
        options.socket,
      )
    } catch (error) {
      if (error instanceof LiveFault && isLiveErrorFor(config, error.code)) throw error
      throw new LiveFault(disconnected)
    }
  }
}
