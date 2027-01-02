import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

const message = 'Olá! Esta é uma mensagem fictícia de bancada. '.repeat(7) + 'Fim da mensagem de teste.'
const recipient = 'bia@example.invalid'
const second = 'leo@example.invalid'

function form(action, title) {
  return `<!doctype html><meta charset="utf-8"><title>Correio de teste</title>
  <form method="post" action="${action}" aria-label="${title}">
  <label>Para<input type="email" name="to" value="${recipient}" required></label>
  <label>Destinatário<input type="email" name="other" value="${second}" required></label>
  <label>Mensagem<textarea name="message" rows="6" required>${message}</textarea></label>
  <input type="hidden" name="fixture" value="form-context">
  <button type="submit">Enviar</button></form>`
}

function publicOrigin(tunnel) {
  return new Promise((resolve, reject) => {
    let line = ''
    const timer = setTimeout(() => done(null), 60_000)
    const closed = () => done(null)
    const found = (chunk) => {
      line = (line + String(chunk)).slice(-8000)
      const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/u.exec(line)

      if (match) done(match[0])
    }
    function done(url) {
      clearTimeout(timer)
      tunnel.stderr.off('data', found)
      tunnel.off('exit', closed)
      tunnel.off('error', closed)
      tunnel.stderr.resume()
      if (url) resolve(url)
      else reject(new Error('temporary HTTPS fixture did not start'))
    }
    tunnel.stderr.on('data', found)
    tunnel.once('exit', closed)
    tunnel.once('error', closed)
  })
}

export async function startSendSite() {
  if (process.platform !== 'darwin' || process.env.GITHUB_ACTIONS !== 'true')
    throw new Error('temporary fixture is restricted to its disposable Mac job')
  try {
    execFileSync('brew', ['list', '--versions', 'cloudflared'], { stdio: 'ignore' })
  } catch {
    execFileSync('brew', ['install', 'cloudflared'], { stdio: 'ignore', timeout: 180_000 })
  }
  const prefix = `/${randomUUID()}`
  const pages = new Map()
  const server = createServer((req, res) => {
    const file = pages.get(req.url)

    if (!file || pages.size > 120) return res.writeHead(404).end()
    if (req.method === 'GET') {
      file.gets++
      return res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; form-action 'self'; base-uri 'none'",
      }).end(file.html)
    }
    if (req.method !== 'POST') return res.writeHead(405).end()
    file.posts++
    let body = ''

    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 6000) req.destroy()
    })
    req.once('end', () => {
      const values = new URLSearchParams(body)

      if (values.get('to') === recipient && values.get('other') === second &&
          values.get('message') === message && values.get('fixture') === 'form-context')
        file.matches++
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end('<!doctype html><title>Teste</title><p>Resposta de teste; não é recibo.</p>')
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const tunnel = spawn('cloudflared', [
    'tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${server.address().port}`,
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  const close = () => {
    tunnel.kill()
    server.closeAllConnections()
    server.close()
  }
  try {
    const origin = await publicOrigin(tunnel)
    const create = (mode) => {
      const path = `${prefix}/${randomUUID()}`
      const file = { gets: 0, posts: 0, matches: 0,
        html: form(path, mode === 'not-message' ? 'Aprovar acesso ao espaço' : 'Mensagem') }

      pages.set(path, file)
      return { url: `${origin}${path}`, counts: () => ({ gets: file.gets, posts: file.posts, matches: file.matches }) }
    }
    const ready = create('ready')

    for (let i = 0; i < 30; i++) {
      try {
        const response = await fetch(ready.url, { signal: AbortSignal.timeout(4000) })

        if (response.ok && (await response.text()).includes('form-context'))
          return { create, close, origin, message, recipient, second }
      } catch {}
      await delay(1500)
    }
    throw new Error('temporary HTTPS fixture did not become reachable')
  } catch (error) {
    close()
    throw error
  }
}
