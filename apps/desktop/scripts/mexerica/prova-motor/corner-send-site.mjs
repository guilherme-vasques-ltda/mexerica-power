import { execFile, execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const message = 'Olá! Esta é uma mensagem fictícia de bancada. '.repeat(7) + 'Fim da mensagem de teste.'
const recipient = 'bia@example.invalid'
const second = 'leo@example.invalid'
const run = promisify(execFile)
const nonMessages = [
  ['Adicionar colaborador', 'Enviar', 'pt-BR'],
  ['Publicar documento compartilhado', 'Enviar', 'pt-BR'],
  ['Entregar crédito a otra persona', 'Enviar', 'es'],
  ['Apoyar la campaña', 'Enviar', 'es'],
  ['Alta de boletín', 'Enviar', 'es'],
  ['Adresse de connexion', 'Envoyer', 'fr'],
  ['Retrouver mon identifiant', 'Envoyer', 'fr'],
  ['Benutzerkonto entfernen', 'Senden', 'de'],
  ['Vertrag auslaufen lassen', 'Senden', 'de'],
  ['Demande de validation', 'Envoyer', 'fr'],
]

function form(action, title, label = 'Enviar', lang = 'pt-BR', proof = '', text = message) {
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>Correio de teste</title>
  <form method="post" action="${action}" aria-label="${title}">
  <label>Para<input type="email" name="to" value="${recipient}" required></label>
  <label>Destinatário<input type="email" name="other" value="${second}" required></label>
  <label for="message">Mensagem</label><textarea id="message" name="message" rows="6" required>${text}</textarea>
  <input type="hidden" name="csrf" value="form-context">
  ${proof}<button type="submit">${label}</button></form>`
}

function widget(index) {
  const [type, script, key] = index % 2 === 0
    ? ['cf-turnstile', 'https://challenges.cloudflare.com/turnstile/v0/api.js', '3x00000000000000000000FF']
    : ['h-captcha', 'https://js.hcaptcha.com/1/api.js', '10000000-ffff-ffff-ffff-000000000001']

  return `<!doctype html><meta charset="utf-8"><title>Verificação humana</title>
  <p>Confirme que é uma pessoa para continuar.</p>
  <div class="${type}" data-sitekey="${key}"></div><script src="${script}" async defer></script>`
}

async function waitForPublicDNS(url) {
  const query = new URL('https://dns.google/resolve')

  query.searchParams.set('name', new URL(url).hostname)
  query.searchParams.set('type', 'A')
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(query, { signal: AbortSignal.timeout(4000) })
      const dns = response.ok && await response.json()

      if (dns?.Status === 0 && dns.Answer?.some(({ type }) => type === 1)) return
    } catch {}
    await delay(3000)
  }
  throw new Error('tunnel-public-dns-not-ready')
}

function publicOrigin(tunnel) {
  return new Promise((resolve, reject) => {
    let line = ''
    const timer = setTimeout(() => done(null, 'tunnel-start-timeout'), 60_000)
    const exited = () => done(null, 'tunnel-process-exited')
    const failed = () => done(null, 'tunnel-process-not-launched')
    const found = (chunk) => {
      line = (line + String(chunk)).slice(-8000)
      const match = /\|\s+(https:\/\/[a-z0-9-]+\.trycloudflare\.com)\s+\|/u.exec(line)

      if (match) done(match[1])
    }
    function done(url, failure) {
      clearTimeout(timer)
      tunnel.stderr.off('data', found)
      tunnel.off('exit', exited)
      tunnel.off('error', failed)
      tunnel.stderr.resume()
      if (url) resolve(url)
      else reject(new Error(failure))
    }
    tunnel.stderr.on('data', found)
    tunnel.once('exit', exited)
    tunnel.once('error', failed)
  })
}

export async function startSendSite(checkpoint) {
  if (process.platform !== 'darwin' || process.env.GITHUB_ACTIONS !== 'true')
    throw new Error('not-disposable-mac')
  await checkpoint('tunnel-package')
  try {
    execFileSync('brew', ['list', '--versions', 'cloudflared'], { stdio: 'ignore' })
  } catch {
    try {
      execFileSync('brew', ['install', 'cloudflared'], { stdio: 'ignore', timeout: 180_000 })
    } catch {
      throw new Error('tunnel-package-failed')
    }
  }
  const prefix = `/${randomUUID()}`
  const pages = new Map()
  const server = createServer((req, res) => {
    const file = pages.get(req.url)

    if (!file || pages.size > 120) return res.writeHead(404).end()
    if (req.method === 'GET' && file.widget) {
      file.gets++
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        .end(file.html)
    }
    if (req.method === 'GET') {
      file.gets++
      return res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-src 'self'",
      }).end(file.html)
    }
    if (req.method !== 'POST') return res.writeHead(405).end()
    file.posts++
    if (file.human) return res.writeHead(403).end('Verificação humana necessária.')
    let body = ''

    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 6000) req.destroy()
    })
    req.once('end', () => {
      const values = new URLSearchParams(body)

      if (values.get('to') === recipient && values.get('other') === second &&
          values.get('message') === message && values.get('csrf') === 'form-context')
        file.matches++
      if (file.response === 'closed') return res.destroy()
      const text = '<!doctype html><title>Teste</title><p>Resposta de teste; não é recibo.</p>'

      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        ...(file.response === 'cut' && { 'Content-Length': Buffer.byteLength(text) + 8192 }),
      })
      if (file.response === 'cut') {
        res.write(text)
        return setTimeout(() => res.destroy(), 150)
      }
      res.end(text)
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  await checkpoint('tunnel-start')
  const tunnel = spawn('cloudflared', [
    'tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', `http://127.0.0.1:${server.address().port}`,
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  let connectorReady = false

  tunnel.stderr.on('data', (chunk) => {
    if (String(chunk).includes('Registered tunnel connection')) connectorReady = true
  })
  const close = () => {
    tunnel.kill()
    server.closeAllConnections()
    server.close()
  }
  try {
    const origin = await publicOrigin(tunnel)
    await checkpoint('tunnel-public-dns')
    await waitForPublicDNS(origin)
    await checkpoint('tunnel-https-ready')
    const create = (mode, index = 0) => {
      const path = `${prefix}/${randomUUID()}`
      const [title, label, lang] = mode === 'not-message' ? nonMessages[index] : ['Mensagem', 'Enviar', 'pt-BR']
      const standard = mode === 'ordinary'
        ? '<label for="city">Cidade</label><input id="city"><fieldset><legend>Semana</legend><label><input id="tuesday" type="radio" name="day">Terça</label></fieldset>'
        : null
      const human = mode === 'human'
      const frame = { widget: true, gets: 0, html: widget(index) }
      const proof = human ? `<iframe title="Verificação humana" src="${path}/human"></iframe>` : ''
      const file = { gets: 0, posts: 0, matches: 0, human,
        response: mode === 'cut' ? (index % 2 === 0 ? 'cut' : 'closed') : 'normal',
        html: standard ?? form(path, title, label, lang, proof, mode === 'opening' ? 'Olá!' : message),
      }

      pages.set(path, file)
      if (human) pages.set(`${path}/human`, frame)
      return {
        url: `${origin}${path}`,
        label,
        counts: () => ({ gets: file.gets, posts: file.posts, matches: file.matches, widgetGets: frame.gets }),
      }
    }
    const ready = create('ready')

    let reason = 'unreachable'
    const dnsDeadline = Date.now() + 150_000

    for (let i = 0; i < 16 || (reason === 'dns' && Date.now() < dnsDeadline); i++) {
      try {
        const { stdout } = await run(
          'curl', ['--silent', '--max-time', '5', '--write-out', '\n%{http_code}', ready.url],
          { timeout: 6000, maxBuffer: 32_768 },
        )
        const status = /\n(\d{3})$/u.exec(stdout)?.[1]

        if (status === '200' && stdout.includes('form-context'))
          return { create, close, origin, message, recipient, second }
        reason = status ? `http-${status}` : 'no-http'
      } catch (error) {
        reason = ({ 6: 'dns', 7: 'connect', 28: 'timeout', 35: 'tls', 60: 'untrusted-tls' })[error?.code] ??
          'unreachable'
      }
      await delay(1500)
    }
    throw new Error(connectorReady ? `tunnel-https-${reason}` : 'tunnel-edge-not-connected')
  } catch (error) {
    close()
    throw error
  }
}
