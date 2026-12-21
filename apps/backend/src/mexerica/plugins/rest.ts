// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  extractWwwAuthenticateErrorCode,
  extractWwwAuthenticateErrorDescription,
  isRevokedRefreshError,
} from '../oauth-refresh-errors'

import { Rejected } from './adapter'
import { createCapy } from './rest-capy'
import { cloudroomTransport, createCloudroom } from './rest-cloudroom'
import { createCursor } from './rest-cursor'
import { capySpend } from './rest-spend'
import { createDevin } from './rest-devin'
import { origins, requireValid } from './rest-shared'

import type { Adapter } from './adapter'

export type RestTransport = (url: string, init: RequestInit) => Promise<Response>

/**
 * Injectable transports for offline tests; production hosts and timeouts cannot be overridden.
 * A person-typed address goes through `endpoint`, which refuses private hosts and redirects.
 */
export function createRestAdapters(
  transport?: RestTransport,
  endpoint: RestTransport = transport ?? cloudroomTransport(),
): {
  capy: Adapter
  devin: Adapter
  cursor: Adapter
  cloudroom: Adapter
} {
  const fixed: RestTransport = transport ?? ((url, init) => fetch(url, init))

  function request(
    provider: keyof typeof origins,
    token: string,
    path: string,
    method = 'GET',
    body?: unknown,
    organization?: string,
  ): Promise<unknown> {
    return send(fixed, `${origins[provider]}${path}`, token, method, body, organization)
  }

  async function send(
    via: RestTransport,
    url: string,
    token: string,
    method: string,
    body?: unknown,
    organization?: string,
  ): Promise<unknown> {
    requireValid(
      typeof token === 'string' &&
        token.length > 0 &&
        token.length <= 4096 &&
        /^[\x21-\x7e]+$/.test(token),
    )
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const operation = async () => {
      const response = await via(url, {
        method,
        redirect: 'error',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(organization ? { 'x-cog-org-id': organization } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })

      if (!response.ok) {
        const wwwAuth = response.headers.get('www-authenticate')

        await response.body?.cancel()
        if ([400, 401, 402, 403, 404, 409, 410, 422, 429].includes(response.status)) {
          const revoked =
            response.status === 401 ||
            (response.status === 403 &&
              isRevokedRefreshError(
                extractWwwAuthenticateErrorCode(wwwAuth),
                extractWwwAuthenticateErrorDescription(wwwAuth),
              ))

          let reason: 'credential_rejected' | 'insufficient_scope' | undefined

          if (revoked) reason = 'credential_rejected'
          else if (response.status === 403) reason = 'insufficient_scope'

          throw new Rejected(
            `Serviço recusou a operação (HTTP ${String(response.status)}).`,
            response.status,
            revoked,
            reason,
          )
        }
        throw new Error('Serviço indisponível; resultado da operação incerto.')
      }
      if (!response.headers.get('content-type')?.toLowerCase().includes('application/json'))
        throw new Error('Resposta inválida do serviço.')
      const reader = response.body?.getReader()

      if (!reader) throw new Error('Resposta vazia do serviço.')
      try {
        const chunks: Uint8Array[] = []
        let length = 0

        for (;;) {
          const part = await reader.read()

          if (part.done) break
          const chunk: unknown = part.value

          if (!(chunk instanceof Uint8Array)) throw new Error('Resposta inválida do serviço.')
          length += chunk.byteLength
          if (length > 1_048_576) throw new Error('Resposta excedeu o limite.')
          chunks.push(chunk)
        }
        const bytes = new Uint8Array(length)
        let offset = 0

        for (const chunk of chunks) {
          bytes.set(chunk, offset)
          offset += chunk.byteLength
        }

        return JSON.parse(new TextDecoder().decode(bytes)) as unknown
      } finally {
        await reader.cancel().catch(() => {})
        reader.releaseLock()
      }
    }

    try {
      return await Promise.race([
        operation(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort()
            reject(new Error('Tempo limite do serviço.'))
          }, 15_000)
        }),
      ])
    } catch (error) {
      if (error instanceof Rejected) throw error
      // Never retain the original cause: transports can embed bearer tokens in errors.
      // eslint-disable-next-line preserve-caught-error
      throw new Error('Não foi possível confirmar a resposta do serviço.')
    } finally {
      clearTimeout(timer)
      controller.abort()
    }
  }

  return {
    capy: { ...createCapy(request), spend: capySpend(request) },
    devin: createDevin(request),
    cursor: createCursor(request),
    cloudroom: createCloudroom((base, token, path, method = 'GET', body) =>
      send(endpoint, `${base}${path}`, token, method, body),
    ),
  }
}

export const { capy, devin, cursor, cloudroom } = createRestAdapters()
