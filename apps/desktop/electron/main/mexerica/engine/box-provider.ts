import dns from 'node:dns/promises'
import https from 'node:https'
import { BlockList, isIP, SocketAddress } from 'node:net'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import tls from 'node:tls'

import type { LookupAddress } from 'node:dns'

/* eslint-disable sonarjs/no-hardcoded-ip -- Standard public and special-use CIDR ranges. */
const blocked = new BlockList()

for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  blocked.addSubnet(network, prefix, 'ipv4')

const globalV6 = new BlockList()

globalV6.addSubnet('2000::', 3, 'ipv6')
for (const [network, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  blocked.addSubnet(network, prefix, 'ipv6')
/* eslint-enable sonarjs/no-hardcoded-ip */

const denied = () => new Error('Box providers require a verified public HTTPS destination.')
const aborted = () => new DOMException('The request was aborted.', 'AbortError')

function requireActive(signal: AbortSignal) {
  if (signal.aborted) throw aborted()
}

function publicAddress({ address, family }: LookupAddress): boolean {
  if (address.includes('%') || isIP(address) !== family) return false
  if (family === 4) return !blocked.check(address, 'ipv4')

  return family === 6 && globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6')
}

async function resolvePublicAddress(hostname: string, signal: AbortSignal): Promise<LookupAddress> {
  requireActive(signal)
  const family = isIP(hostname)

  if (family) {
    const literal = { address: hostname, family }

    if (!publicAddress(literal)) throw denied()

    return literal
  }
  if (!hostname.includes('.') || /\.(?:localhost|local|svc)$/u.test(hostname)) throw denied()

  const addresses = await new Promise<LookupAddress[]>((resolve, reject) => {
    const cancel = () => reject(aborted())

    signal.addEventListener('abort', cancel, { once: true })
    void dns
      .lookup(`${hostname}.`, { all: true })
      .then(resolve, () => reject(denied()))
      .finally(() => signal.removeEventListener('abort', cancel))
  })

  requireActive(signal)
  const target = addresses.find((address) => address.family === 4) ?? addresses.at(0)

  if (!target || addresses.some((address) => !publicAddress(address))) throw denied()

  return target
}

function publicAgent(hostname: string, port: number, target: LookupAddress, signal: AbortSignal) {
  const agent = new https.Agent({ keepAlive: false, maxCachedSessions: 0 })
  const family = target.family === 4 ? 'ipv4' : 'ipv6'
  const address = new SocketAddress({ address: target.address, family }).address

  agent.createConnection = (_options, ready) => {
    if (!ready || signal.aborted) throw aborted()
    const socket = tls.connect({
      host: address,
      port,
      servername: isIP(hostname) ? '' : hostname,
      rejectUnauthorized: true,
      checkServerIdentity: (_name, cert) => tls.checkServerIdentity(hostname, cert),
      lookup: (_name, _lookupOptions, callback) => callback(denied(), '', 0),
    })
    const complete = (error: Error | null) => {
      signal.removeEventListener('abort', cancel)
      socket.removeListener('error', failed)
      socket.removeListener('secureConnect', secured)
      socket.removeListener('close', failed)
      if (error) socket.destroy()
      ready(error, socket)
    }
    const cancel = () => complete(aborted())
    const failed = () => complete(denied())
    const secured = () => {
      const peer = socket.remoteAddress
      const verified =
        socket.authorized &&
        socket.remotePort === port &&
        peer &&
        publicAddress({ address: peer, family: target.family }) &&
        new SocketAddress({ address: peer, family }).address === address

      complete(verified ? null : denied())
    }

    signal.addEventListener('abort', cancel, { once: true })
    socket.once('secureConnect', secured)
    socket.once('error', failed)
    socket.once('close', failed)

    return null
  }

  return agent
}

export async function boxProviderFetch(raw: string, init: RequestInit): Promise<Response> {
  let url: URL

  try {
    url = new URL(raw)
  } catch {
    throw denied()
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw denied()

  const hostname = url.hostname.replace(/^\[|\]$|\.$/gu, '')
  const input = new Request(url, { ...init, redirect: 'error' })
  const { signal } = input
  const target = await resolvePublicAddress(hostname, signal)

  requireActive(signal)
  const port = url.port ? Number(url.port) : 443
  const agent = publicAgent(hostname, port, target, signal)
  const headers = new Headers(input.headers)

  for (const header of [
    'host',
    'proxy-authorization',
    'proxy-connection',
    'connection',
    'content-length',
    'transfer-encoding',
    'upgrade',
    'expect',
    'te',
    'trailer',
  ])
    headers.delete(header)
  headers.set('accept-encoding', 'identity')
  const text = typeof init.body === 'string' ? init.body : undefined

  if (text !== undefined) headers.set('content-length', String(Buffer.byteLength(text)))

  return await new Promise<Response>((resolve, reject) => {
    const request = https.request(
      url,
      {
        agent,
        method: input.method,
        headers: Object.fromEntries(headers),
        signal,
      },
      (reply) => {
        const status = reply.statusCode ?? 502

        if ([301, 302, 303, 307, 308].includes(status)) {
          reply.destroy()
          reject(new Error('Box provider redirects are not allowed.'))

          return
        }
        if (reply.headers['content-encoding'] && reply.headers['content-encoding'] !== 'identity') {
          reply.destroy()
          reject(new Error('Box provider returned an unsupported content encoding.'))

          return
        }

        try {
          const responseHeaders = new Headers()

          for (const [name, values] of Object.entries(reply.headersDistinct))
            for (const value of values ?? []) responseHeaders.append(name, value)
          const empty = input.method === 'HEAD' || [204, 205, 304].includes(status)

          if (empty) reply.resume()
          const body = empty ? null : (Readable.toWeb(reply) as ReadableStream<Uint8Array>)

          resolve(new Response(body, { status, headers: responseHeaders }))
        } catch {
          reply.destroy()
          reject(denied())
        }
      },
    )

    const failed = () => reject(signal.aborted ? aborted() : denied())

    request.once('error', failed)
    request.once('close', failed)
    if (text !== undefined || !input.body) request.end(text)
    else void pipeline(Readable.fromWeb(input.body), request).catch(failed)
  })
}
