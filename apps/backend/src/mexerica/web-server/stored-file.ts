// A file of a conversation, read for the page: the page may only connect to this server, and the
// object storage answers no other origin. The page names the API's own route for the file, never an
// address; the address comes from the API.
import { apiPath } from './allowed'
import { apiHeaders } from './api-call'
import { webClientRefused } from './forward'
import { DATA_HEADERS, refusal } from './headers'

import type { IsPassed } from './allowed'
import type { ApiConfig } from './api-call'
import type { Visitor } from '@/mexerica/web-client-channel'

export const STORED_FILE_PATH = '/api/web-file'
/** The only routes of the API whose answer this server follows. */
const RESOLVES = [
  /^\/(?:agent-sessions\/[^/]+\/)?teams\/[^/]+\/file-transfers\/[^/]+\/download$/u,
  /^\/agent\/channels\/[^/]+\/attachments\/[^/]+$/u,
]

const missing = () => refusal(404, 'not_found', 'Not found')

type Group = { files?: { id?: unknown; downloadUrl?: unknown }[] }

export function createStoredFile(config: ApiConfig, isPassed: IsPassed) {
  return async (request: Request, url: URL, visitor: Visitor, token: string) => {
    const from = url.searchParams.get('from') ?? ''

    if (!from.startsWith('/') || from.startsWith('//')) return missing()
    const asked = new URL(from, 'http://page.invalid')
    const path = apiPath(`/api${asked.pathname}`)

    if (path === null || !RESOLVES.some((route) => route.test(path)) || !isPassed('GET', path))
      return missing()
    const target = new URL(`${config.apiUrl}${path}${asked.search}`)
    const headers = apiHeaders(config, request, visitor, 'GET', target)

    headers.set('authorization', `Bearer ${token}`)
    const answer = await fetch(target, {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    })
    const refused = webClientRefused(answer)

    if (refused) return refused
    if (!answer.ok) {
      await answer.body?.cancel()

      return refusal(answer.status, 'file_unavailable', 'This file is not available')
    }
    const group = (await answer.json().catch(() => null)) as Group | null
    const file = group?.files?.find((found) => found.id === url.searchParams.get('file'))
    const address = typeof file?.downloadUrl === 'string' ? file.downloadUrl : ''

    if (!/^https?:\/\//u.test(address)) return missing()
    // Nothing of the person goes to the storage: the address is its own credential.
    // A redirect is not followed: it could lead to an address inside the network.
    const stored = await fetch(address, { redirect: 'error', signal: request.signal }).catch(
      () => null,
    )

    if (!stored?.ok) {
      await stored?.body?.cancel()

      return refusal(502, 'file_unavailable', 'This file is not available')
    }
    // Always a file to save, whatever it is: opened directly, it runs nothing here.
    const back = new Headers({
      ...DATA_HEADERS,
      'content-type': 'application/octet-stream',
      'content-disposition': 'attachment',
    })
    const length = stored.headers.get('content-length')

    if (length && !stored.headers.has('content-encoding')) back.set('content-length', length)

    return new Response(stored.body, { headers: back })
  }
}
