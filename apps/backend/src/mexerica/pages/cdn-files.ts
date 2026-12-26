import { pinnedFetch } from '@/lib/net/safe-outbound'

import { PageTooLargeError } from '../../../../../packages/page-export/src/assemble.ts'
import { SANDBOX_CDNS } from '../../../../../packages/page-export/src/cdns.ts'

import type { FetchAsset, FetchedAsset } from '../../../../../packages/page-export/src/assemble.ts'

/** What the pages service takes, in bytes: a page that loads more than this never fits. */
export const MAX_PAGE_BYTES = 2_000_000
const MAX_FILES = 60
const MAX_REDIRECTS = 4
const FILE_MS = 10_000
const PAGE_MS = 20_000

type Get = (url: string, init: { signal: AbortSignal }) => Promise<Response>

/** The address itself when a page may load from it, over https and with no credentials in it. */
function allowed(raw: string): URL | null {
  const url = URL.parse(raw)

  return url &&
    !url.username &&
    !url.password &&
    (SANDBOX_CDNS as readonly string[]).includes(url.origin)
    ? url
    : null
}

/**
 * The files one page loads, read only from the CDNs its preview may use. The page is the Bot's to
 * write, so its addresses are not trusted: every hop is checked before it is asked, nothing of ours
 * goes with the request, and the page's files share one limit of size, number and time.
 */
export function cdnFiles(get: Get = pinnedFetch): FetchAsset {
  const page = AbortSignal.timeout(PAGE_MS)
  let files = 0
  let room = MAX_PAGE_BYTES

  const read = async (response: Response): Promise<Uint8Array> => {
    const chunks: Uint8Array[] = []

    for await (const chunk of response.body ?? []) {
      room -= chunk.byteLength
      if (room < 0) throw new PageTooLargeError()
      chunks.push(chunk)
    }

    return Buffer.concat(chunks)
  }

  const load = async (raw: string): Promise<FetchedAsset | null> => {
    const signal = AbortSignal.any([page, AbortSignal.timeout(FILE_MS)])
    let url = allowed(raw)

    for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
      const response = await get(url.href, { signal })
      const location = response.headers.get('location')

      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel()
        url = allowed(URL.parse(location, url.href)?.href ?? '')
        continue
      }
      if (!response.ok || response.headers.has('content-encoding')) {
        await response.body?.cancel()

        return null
      }

      return {
        contentType: response.headers.get('content-type') ?? '',
        bytes: await read(response),
      }
    }

    return null
  }

  return async (url) => {
    if (!allowed(url) || ++files > MAX_FILES) return null
    try {
      return await load(url)
    } catch (error) {
      if (error instanceof PageTooLargeError) throw error

      return null
    }
  }
}
