import { lookup } from 'node:dns/promises'
import { createServer } from 'node:http'
import { connect, isIP } from 'node:net'
import { isPublicAddress } from '../../../../mexerica/icon-link.ts'
import { webDestination } from './destination.ts'

import type { Socket } from 'node:net'

const LOOPBACK = '127.0.0.1'
const CONNECT_MS = 10_000
const MAX_SOCKETS = 128

type Resolve = (hostname: string) => Promise<{ address: string; family: number }[]>

export async function publicTarget(
  authority: string,
  resolve: Resolve = (hostname) => lookup(hostname, { all: true }),
) {
  if (!/^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\]):443$/iu.test(authority)) return null
  const url = webDestination(`https://${authority}`)

  if (!url) return null
  const host = url.hostname.replace(/^\[|\]$/gu, '')
  const family = isIP(host)
  const addresses = family ? [{ address: host, family }] : await resolve(host)

  return addresses.every(
    ({ address, family }) => isIP(address) === family && isPublicAddress(address),
  )
    ? (addresses[0] ?? null)
    : null
}

export async function openEgress() {
  const sockets = new Set<Socket>()
  const server = createServer({ maxHeaderSize: 4096 }, (_request, response) => {
    response.writeHead(403, { Connection: 'close' }).end()
  })
  let closed = false

  function track(socket: Socket) {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
  }

  const close = () => {
    closed = true
    for (const socket of sockets) socket.destroy()
    if (server.listening) server.close()
  }

  server.maxConnections = MAX_SOCKETS
  server.on('connection', track)
  server.on('connect', (request, client, head) => {
    client.pause()
    const deadline = setTimeout(() => client.destroy(), CONNECT_MS)

    client.once('close', () => clearTimeout(deadline))
    void publicTarget(request.url ?? '')
      .then((target) => {
        if (closed || client.destroyed || !target) return client.destroy()
        const upstream = connect({ host: target.address, port: 443, family: target.family })

        track(upstream)
        upstream.on('close', () => client.destroy())
        client.on('close', () => upstream.destroy())
        upstream.once('connect', () => {
          if (closed || client.destroyed) return upstream.destroy()
          clearTimeout(deadline)
          client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
          if (head.length) upstream.write(head)
          client.pipe(upstream).pipe(client)
        })
      })
      .catch(() => client.destroy())
  })
  const port = await new Promise<number>((ready, reject) => {
    server.once('error', reject)
    server.listen(0, LOOPBACK, () => {
      const address = server.address()

      server.off('error', reject)
      server.on('error', close)
      if (!address || typeof address === 'string') {
        close()
        reject(new Error('Browser network unavailable'))
      } else ready(address.port)
    })
  })

  return { proxyRules: `http://${LOOPBACK}:${port}`, close }
}
