import { createServer, request } from 'node:http'
import { connect } from 'node:net'

export async function transport(api) {
  const target = new URL(api)
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1') throw new Error('not_loopback')
  const upgrades = new Set()
  const tunnels = new Map()
  const openings = new Map()
  let selected
  const selectedTunnels = () => [...tunnels].filter(([, device]) => device === selected).map(([socket]) => socket)
  let cutAt = 0
  let rejoinedMs = null
  const server = createServer((req, res) => {
    if (!req.url?.startsWith('/') || req.url.startsWith('//')) return res.writeHead(400).end()
    const forward = request({ hostname: target.hostname, port: target.port, path: req.url, method: req.method, headers: req.headers }, (upstream) => {
      res.writeHead(upstream.statusCode, upstream.headers)
      upstream.pipe(res)
    })
    forward.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
    req.pipe(forward)
  })
  server.on('upgrade', (req, socket, head) => {
    const match = /^\/agent\/devices\/([^/]+)\/runtime-tunnel(?:\?|$)/.exec(req.url)
    let device
    try { if (match) device = decodeURIComponent(match[1]) } catch { }
    upgrades.add(socket)
    const upstream = connect(Number(target.port), target.hostname, () => {
      if (socket.destroyed) return upstream.destroy()
      upstream.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${req.rawHeaders.reduce((all, item, i) => all + item + (i % 2 ? '\r\n' : ': '), '')}\r\n`)
      upstream.write(head)
      if (device) {
        let status = ''
        const inspect = (part) => {
          status += part.toString('ascii', 0, 64)
          if (!status.includes('\r\n') && status.length < 64) return
          upstream.off('data', inspect)
          if (!/^HTTP\/1\.[01] 101 /.test(status)) return
          tunnels.set(socket, device)
          openings.set(device, (openings.get(device) ?? 0) + 1)
          if (device === selected && cutAt && rejoinedMs === null) rejoinedMs = Date.now() - cutAt
        }
        upstream.on('data', inspect)
      }
      upstream.pipe(socket).pipe(upstream)
    })
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
    socket.on('close', () => { upgrades.delete(socket); tunnels.delete(socket); upstream.destroy() })
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    selectDevice(device) { selected = device },
    cut() {
      const active = selectedTunnels()
      if (cutAt || active.length !== 1) return false
      cutAt = Date.now()
      active[0].destroy()
      return true
    },
    state: () => ({ opened: openings.get(selected) ?? 0, active: selectedTunnels().length, cut: Boolean(cutAt), rejoinedMs }),
    close() {
      for (const socket of upgrades) socket.destroy()
      server.closeAllConnections()
      server.close()
    },
  }
}
