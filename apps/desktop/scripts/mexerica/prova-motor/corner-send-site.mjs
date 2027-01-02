import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

const message = 'Olá! Esta é uma mensagem fictícia de bancada. '.repeat(7) + 'Fim da mensagem de teste.'
const recipient = 'bia@example.invalid'
const second = 'leo@example.invalid'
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

function form(action, title, label = 'Enviar', lang = 'pt-BR') {
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>Correio de teste</title>
  <form method="post" action="${action}" aria-label="${title}">
  <label>Para<input type="email" name="to" value="${recipient}" required></label>
  <label>Destinatário<input type="email" name="other" value="${second}" required></label>
  <label>Mensagem<textarea name="message" rows="6" required>${message}</textarea></label>
  <input type="hidden" name="csrf" value="form-context">
  <button type="submit">${label}</button></form>`
}

function publicOrigin(tunnel) {
  return new Promise((resolve, reject) => {
    let line = ''
    const timer = setTimeout(() => done(null, 'tunnel-start-timeout'), 60_000)
    const exited = () => done(null, 'tunnel-process-exited')
    const failed = () => done(null, 'tunnel-process-not-launched')
    const found = (chunk) => {
      line = (line + String(chunk)).slice(-8000)
      const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/u.exec(line)

      if (match) done(match[0])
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
          values.get('message') === message && values.get('csrf') === 'form-context')
        file.matches++
      if (file.response === 'closed') return res.destroy()
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      const text = '<!doctype html><title>Teste</title><p>Resposta de teste; não é recibo.</p>'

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
    'tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${server.address().port}`,
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  const close = () => {
    tunnel.kill()
    server.closeAllConnections()
    server.close()
  }
  try {
    const origin = await publicOrigin(tunnel)
    await checkpoint('tunnel-https-ready')
    const create = (mode, index = 0) => {
      const path = `${prefix}/${randomUUID()}`
      const [title, label, lang] = mode === 'not-message' ? nonMessages[index] : ['Mensagem', 'Enviar', 'pt-BR']
      const standard = mode === 'ordinary'
        ? '<label for="city">Cidade</label><input id="city"><fieldset><legend>Semana</legend><label><input id="tuesday" type="radio" name="day">Terça</label></fieldset>'
        : null
      const file = {
        gets: 0, posts: 0, matches: 0, response: index < 10 ? 'normal' : index < 15 ? 'closed' : 'cut',
        html: standard ?? form(path, title, label, lang),
      }

      pages.set(path, file)
      return {
        url: `${origin}${path}`,
        label,
        counts: () => ({ gets: file.gets, posts: file.posts, matches: file.matches }),
      }
    }
    const ready = create('ready')

    let status

    for (let i = 0; i < 30; i++) {
      try {
        const response = await fetch(ready.url, { signal: AbortSignal.timeout(4000) })

        status = response.status
        if (response.ok && (await response.text()).includes('form-context'))
          return { create, close, origin, message, recipient, second }
      } catch {}
      await delay(1500)
    }
    throw new Error(status === undefined ? 'tunnel-https-unreachable' : `tunnel-http-${status}`)
  } catch (error) {
    close()
    throw error
  }
}
