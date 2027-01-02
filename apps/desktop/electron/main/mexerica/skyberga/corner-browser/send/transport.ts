import { once } from 'node:events'
import { request } from 'node:http'
import { isIP } from 'node:net'
import { connect } from 'node:tls'
import { publicTarget } from '../egress.ts'
import type { SendStatus } from './journal.ts'

const COPY_HEADERS = [
  'origin',
  'referer',
  'sec-fetch-site',
  'sec-fetch-mode',
  'sec-fetch-dest',
  'sec-fetch-user',
  'user-agent',
  'accept-language',
  'content-type',
  'cookie',
] as const

export type CornerPost = { url: URL; body: Buffer; headers: Partial<Record<string, string>> }
type Options = {
  post: CornerPost
  pageOrigin: string
  certificate: string
  signal: AbortSignal
  beforeBody: () => Promise<void>
}
type Outcome = { status: SendStatus; setCookie?: string[] }

export function approvedHeaders(post: CornerPost, pageOrigin: string) {
  const { url, headers, body } = post

  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.origin !== pageOrigin ||
    url.search ||
    url.hash ||
    !body.length ||
    body.length > 32_768 ||
    headers.origin !== pageOrigin ||
    !headers.referer ||
    URL.parse(headers.referer)?.origin !== pageOrigin ||
    headers['sec-fetch-site'] !== 'same-origin' ||
    headers['sec-fetch-mode'] !== 'navigate' ||
    headers['sec-fetch-dest'] !== 'document' ||
    headers['content-type']?.split(';')[0]?.toLowerCase() !== 'application/x-www-form-urlencoded' ||
    !headers['user-agent'] ||
    headers.authorization !== undefined ||
    headers['proxy-authorization'] !== undefined
  )
    return null
  const kept: Record<string, string> = {}

  for (const key of COPY_HEADERS) {
    const value = headers[key]

    if (value === undefined) continue
    if (value.length > 8192 || /[\r\n\0]/u.test(value)) return null
    kept[key] = value
  }

  return kept
}

export async function sendCornerPost(options: Options): Promise<Outcome> {
  const { post, pageOrigin, certificate, beforeBody } = options
  const { url } = post
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(10_000)])
  const headers = approvedHeaders(post, pageOrigin)

  if (!headers || signal.aborted || isIP(url.hostname.replace(/^\[|\]$/gu, '')))
    return { status: 'not-sent' }
  let started = false

  try {
    const target = await publicTarget(`${url.hostname}:443`)

    if (!target || signal.aborted) return { status: 'not-sent' }
    const socket = connect({
      host: target.address,
      port: 443,
      servername: url.hostname,
      rejectUnauthorized: true,
      ALPNProtocols: ['http/1.1'],
    })

    try {
      await once(socket, 'secureConnect', { signal })
      if (!socket.authorized || socket.getPeerCertificate().fingerprint256 !== certificate)
        return { status: 'not-sent' }
      const req = request({
        hostname: url.hostname,
        port: 443,
        defaultPort: 443,
        path: url.pathname,
        method: 'POST',
        headers: { ...headers, Connection: 'close', 'Content-Length': post.body.length },
        createConnection: () => socket,
        maxHeaderSize: 24_576,
        signal,
      })
      const reply = new Promise<string[] | undefined>((resolve) => {
        req.once('response', (response) => {
          const cookies = response.headers['set-cookie']

          resolve(cookies && cookies.length <= 32 ? cookies : undefined)
          response.destroy()
        })
        req.once('error', () => resolve(undefined))
        req.once('close', () => resolve(undefined))
      })

      req.flushHeaders()
      await beforeBody()
      if (signal.aborted || req.destroyed || socket.destroyed) return { status: 'not-sent' }
      started = true
      req.end(post.body)

      return { status: 'unconfirmed', setCookie: await reply }
    } finally {
      socket.destroy()
    }
  } catch {
    return { status: started ? 'unconfirmed' : 'not-sent' }
  }
}
