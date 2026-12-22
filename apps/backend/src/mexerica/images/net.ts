// The one way out of image creation: fal.ai's own hosts over the guarded outbound path, no redirect
// followed and every body capped. A failure carries no address or text from outside.
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'
import { readUpTo } from '@/mexerica/chat-ui/link-unfurl'

import { FAL_HOSTS, onHost } from './fal'

import type { FalRequest } from './fal'

export type FalAnswer =
  | { ok: true; status: number; bytes: Uint8Array }
  /** `sent` is false only when the request surely never left. */
  | { ok: false; sent: boolean; why: 'network' | 'redirect' | 'too_large' }

export type FalHttp = (request: FalRequest) => Promise<FalAnswer>

export async function falFetch(
  request: FalRequest,
  fetchFn: typeof pinnedFetch = pinnedFetch,
): Promise<FalAnswer> {
  const { url, method, headers, body, maxBytes, timeoutMs } = request

  if (!onHost(url, FAL_HOSTS)) return { ok: false, sent: false, why: 'network' }
  try {
    const signal = AbortSignal.timeout(timeoutMs)
    const response = await fetchFn(url, { method, headers, body, signal })
    const refuse = async (why: 'redirect' | 'too_large'): Promise<FalAnswer> => {
      await response.body?.cancel().catch(() => undefined)

      return { ok: false, sent: true, why }
    }

    if (response.status >= 300 && response.status < 400) return await refuse('redirect')
    if (Number(response.headers.get('content-length') ?? 0) > maxBytes)
      return await refuse('too_large')
    const { bytes } = await readUpTo(response, maxBytes + 1)

    return bytes.byteLength > maxBytes
      ? { ok: false, sent: true, why: 'too_large' }
      : { ok: true, status: response.status, bytes }
  } catch (error) {
    return { ok: false, sent: !(error instanceof OutboundBlockedError), why: 'network' }
  }
}
