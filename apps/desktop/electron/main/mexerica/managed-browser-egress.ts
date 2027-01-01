// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { lookup } from 'node:dns/promises'
import { createServer, request } from 'node:http'
import { BlockList, connect, isIPv4 } from 'node:net'

import type { LookupAddress } from 'node:dns'
import type { IncomingHttpHeaders } from 'node:http'
import type { Socket } from 'node:net'

const denied = new BlockList()

// Public IPv4 only. Includes link-local, carrier NAT, documentation and service ranges.
/* eslint-disable sonarjs/no-hardcoded-ip -- the reserved IPv4 ranges are a protocol policy */
for (const [address, bits] of [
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
  denied.addSubnet(address, bits)
denied.addAddress('168.63.129.16') // Azure host services
/* eslint-enable sonarjs/no-hardcoded-ip */

type Lookup = (host: string, options: { all: true; family: 4 }) => Promise<LookupAddress[]>

export async function publicBrowserAddress(
  host: string,
  resolve: Lookup = lookup,
): Promise<string> {
  if (
    host === 'localhost' ||
    !/^[a-z0-9.-]+$/i.test(host) ||
    (!isIPv4(host) &&
      (!host.includes('.') || /\.(internal|local|localhost|home\.arpa)\.?$/i.test(host)))
  )
    throw new Error('Only public sites are available.')
  const addresses = await resolve(host, { all: true, family: 4 })
  const first = addresses.at(0)

  if (!first || addresses.some(({ address }) => !isIPv4(address) || denied.check(address)))
    throw new Error('Only public sites are available.')

  return first.address
}

/** Chromium uses this loopback egress proxy for every HTTP request and HTTPS connection. Each
 * destination, including redirects and subresources, is resolved and connected by address. */
export async function browserEgress() {
  const sockets = new Set<Socket>()
  const server = createServer({ requestTimeout: 15_000 }, (incoming, outgoing) => {
    void (async () => {
      const url = new URL(incoming.url ?? '')

      if (url.protocol !== 'http:' || url.username || url.password || url.port)
        throw new Error('Only public sites are available.')
      const hostname = await publicBrowserAddress(url.hostname)
      const headers: IncomingHttpHeaders = { ...incoming.headers, host: url.host }

      delete headers['proxy-authorization']
      delete headers['proxy-connection']
      const upstream = request(
        {
          hostname,
          port: 80,
          path: url.pathname + url.search,
          headers,
          method: incoming.method,
          agent: false,
        },
        (answer) => {
          outgoing.writeHead(answer.statusCode ?? 502, answer.headers)
          answer.pipe(outgoing)
        },
      )

      upstream.setTimeout(15_000, () => upstream.destroy())
      upstream.on('error', () => outgoing.destroy())
      outgoing.on('close', () => upstream.destroy())
      incoming.pipe(upstream)
    })().catch(() => outgoing.writeHead(403).end())
  })

  server.maxConnections = 64
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
  })
  server.on('connect', (incoming, client, head) => {
    void (async () => {
      const target = /^([a-z0-9.-]+):443$/i.exec(incoming.url ?? '')

      if (!target) throw new Error('Only public sites are available.')
      const address = await publicBrowserAddress(target[1])
      const upstream = connect({ host: address, port: 443 }, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.byteLength) upstream.write(head)
        client.pipe(upstream).pipe(client)
      })

      upstream.setTimeout(30_000, () => upstream.destroy())
      upstream.on('close', () => client.destroy())
      upstream.on('error', () => client.destroy())
      client.on('close', () => upstream.destroy())
      if (client.destroyed) upstream.destroy()
    })().catch(() => client.end('HTTP/1.1 403 Forbidden\r\n\r\n'))
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()

  if (!address || typeof address === 'string') throw new Error('Browser egress is unavailable.')

  return {
    flags: [
      `--proxy-server=http://127.0.0.1:${String(address.port)}`,
      '--proxy-bypass-list=<-loopback>',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--disable-background-networking',
      '--disable-quic',
    ],
    close() {
      for (const socket of sockets) socket.destroy()
      server.close()
    },
  }
}
