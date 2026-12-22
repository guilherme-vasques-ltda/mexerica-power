// The loopback relay between this computer's agents and the address the terminal uses (MEP-1735).
// The agent holds only a relay key, so no conversation, log or config ever has the real one, and
// the relay adds it only while that session answers the person's own request.
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { LOOPBACK, sameKey } from '../../main/mexerica/ai-gateway-relay.ts'

import type { TerminalKeyGrants } from './grants.ts'
import type { TerminalLogin, Upstream } from './find.ts'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

/** The session's credentials folder, which OpenAB names to each agent it starts. */
export const TURN_HEADER = 'x-mexerica-turn'
/** Named as the apps already explain a Bot without an AI, in every language. */
export const NO_AI =
  'No model chosen: connect an AI or choose a model for this Bot before the first message.'

type Holder = { credentials: string; login: TerminalLogin; requests: Set<AbortController> }

const DROPPED = new Set([
  TURN_HEADER,
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'expect',
  'content-length',
  'proxy-authorization',
  'proxy-connection',
  'accept-encoding',
])
const KEPT_BACK = ['connection', 'transfer-encoding', 'content-encoding', 'content-length', 'set-cookie']

function refuse(res: ServerResponse, status: number, type: string, message: string) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ type: 'error', error: { type, code: type, message } }))
}

/** Where a request goes: under the terminal's own address, or nowhere. */
export function targetOf(upstream: Upstream, rest: string): URL | undefined {
  const base = new URL(upstream.base)
  const [route = '', search = ''] = rest.split(/\?(.*)/su)
  // One address serves APIs that start at the host and at /v1: never the version twice.
  const below = base.pathname.endsWith('/v1') ? route.replace(/^\/v1(?=\/)/u, '') : route
  const root = base.pathname.replace(/\/$/u, '')
  const url = URL.parse(`${base.origin}${root}${below}`)

  if (/%2e|%2f|%5c|\\/iu.test(below) || !url) return
  if (url.origin !== base.origin || !url.pathname.startsWith(`${root}/`)) return
  url.search = search
  for (const [name, value] of Object.entries(upstream.query ?? {})) url.searchParams.set(name, value)

  return url
}

/** The agent's headers with the relay key changed for the terminal's, wherever its API puts it. */
export function headersFor(upstream: Upstream, given: IncomingMessage['headers'], relayKey: string) {
  const headers = new Headers()

  for (const [name, value] of Object.entries(given)) {
    if (value === undefined || DROPPED.has(name)) continue
    const said = Array.isArray(value) ? value.join(', ') : value

    if (!said.includes(relayKey)) headers.set(name, said)
    // A terminal that says how it signs in, as Claude Code's does, says it in `headers`.
    else if (!upstream.headers?.authorization && !upstream.headers?.['x-api-key'])
      headers.set(name, said.replaceAll(relayKey, () => upstream.key))
  }
  for (const [name, value] of Object.entries(upstream.headers ?? {})) headers.set(name, value)

  return headers
}

export function createTerminalKeyRelay(
  grants: Pick<TerminalKeyGrants, 'has'>,
  fetchImpl: typeof fetch = fetch,
) {
  const holders = new Map<string, Holder>()
  let server: Server | undefined
  let port: Promise<number> | undefined

  const allowed = (holder: Holder, folder: unknown) =>
    typeof folder === 'string' &&
    path.isAbsolute(folder) &&
    path.dirname(path.resolve(folder)) === holder.credentials &&
    grants.has(path.basename(folder))

  async function relay(req: IncomingMessage, res: ServerResponse) {
    const said = Object.values(req.headers).flat().join('\n')
    const given = /mxt_[\w-]{43}/u.exec(said)?.[0] ?? ''
    const key = [...holders.keys()].find((each) => sameKey(given, each))
    const holder = key ? holders.get(key) : undefined

    if (!LOOPBACK.has(req.socket.remoteAddress ?? '') || !key || !holder)
      return refuse(res, 403, 'permission_error', 'Unknown caller')
    if (!allowed(holder, req.headers[TURN_HEADER]))
      return refuse(res, 403, 'permission_error', NO_AI)
    const [, id = '', rest = ''] = /^\/([^/?]+)(\/.*)$/su.exec(req.url ?? '') ?? []
    const upstream = Object.hasOwn(holder.login.upstreams, id) ? holder.login.upstreams[id] : undefined
    const target = upstream && targetOf(upstream, rest)

    if (!upstream || !target) return refuse(res, 404, 'not_found_error', 'Not found')
    const abort = new AbortController()

    holder.requests.add(abort)
    res.on('close', () => {
      abort.abort()
      holder.requests.delete(abort)
    })
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req)
    let answer: Response

    try {
      answer = await fetchImpl(target, {
        method: req.method,
        headers: headersFor(upstream, req.headers, key),
        // The key goes only to the address the terminal names, never where that one points.
        redirect: 'manual',
        signal: abort.signal,
        ...(body ? { body, duplex: 'half' } : {}),
      } as RequestInit)
    } catch {
      if (!res.headersSent && !res.destroyed)
        refuse(res, 502, 'api_error', 'Could not reach the AI address set up in the terminal.')

      return
    }
    const headers = Object.fromEntries(answer.headers)

    for (const name of KEPT_BACK) Reflect.deleteProperty(headers, name)
    if (answer.status >= 300 && answer.status < 400) {
      await answer.body?.cancel()

      return refuse(res, 502, 'api_error', 'The AI address set up in the terminal has moved.')
    }
    res.writeHead(answer.status, headers)
    if (!answer.body) return void res.end()
    // A cut stream must not look finished.
    await pipeline(Readable.fromWeb(answer.body as never), res).catch(() => res.destroy())
  }

  const listen = () => {
    port ??= new Promise<number>((resolve, reject) => {
      const started = createServer((req, res) => {
        relay(req, res).catch(() => {
          if (res.headersSent) res.destroy()
          else refuse(res, 500, 'api_error', 'The request failed')
        })
      })

      started.once('error', (error) => {
        port = undefined
        reject(error)
      })
      started.listen(0, '127.0.0.1', () => {
        server = started
        const address = started.address()

        resolve(typeof address === 'object' && address ? address.port : 0)
      })
    })

    return port
  }

  const revoke = (key: string) => {
    for (const request of holders.get(key)?.requests ?? []) request.abort()
    holders.delete(key)
  }

  return {
    /** Lets one agent runtime use the terminal's login until it is released. */
    async hold(login: TerminalLogin, openabHome: string) {
      const url = `http://127.0.0.1:${String(await listen())}`
      const key = `mxt_${randomBytes(32).toString('base64url')}`

      holders.set(key, {
        credentials: path.resolve(openabHome, '.openab', 'credentials'),
        login,
        requests: new Set(),
      })

      return { url, key, release: () => revoke(key) }
    },
    close() {
      for (const key of holders.keys()) revoke(key)
      server?.close()
      server?.closeAllConnections()
      server = undefined
      port = undefined
    },
  }
}

export type TerminalKeyRelay = ReturnType<typeof createTerminalKeyRelay>
