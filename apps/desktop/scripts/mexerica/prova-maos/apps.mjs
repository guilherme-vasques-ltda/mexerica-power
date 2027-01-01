// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Real apps of the disposable Mac, and what is seen in them from outside Skyberga.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

import { envio, page } from './pagina.mjs'

export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export const until = async (ready, ms = 4000) => {
  const end = performance.now() + ms
  for (;;) {
    if (await ready()) return true
    if (performance.now() > end) return false
    await wait(120)
  }
}
export const sh = (file, ...args) => {
  try {
    return execFileSync(file, args, { encoding: 'utf8', timeout: 15000, maxBuffer: 1e7 })
  } catch (e) {
    return ''
  }
}
export const olho = (...a) => sh('/tmp/lab/olho', ...a).trim()
export const ver = (id) => JSON.parse(olho('janelas', id) || '[]')
export const foco = (id) => JSON.parse(olho('foco', id) || '[]')[0]
export const CHROME = 'com.google.Chrome',
  NOTAS = 'com.apple.Notes',
  FINDER = 'com.apple.finder',
  AJUSTES = 'com.apple.systempreferences',
  EDITOR = 'com.apple.TextEdit'
export const clip = (t) =>
  t === undefined
    ? sh('/usr/bin/pbpaste')
    : execFileSync('/usr/bin/pbcopy', { input: t, env: { ...process.env, LANG: 'pt_BR.UTF-8' } })
export const frente = async (id, ...args) => {
  sh('/usr/bin/open', '-b', id, ...args)
  const ok = await until(() => olho('frente') === id, 8000)
  await wait(900)
  return ok
}

/** What the test page told, and which opening of it is the current one. */
export const visto = { eventos: [], pagina: '', arquivo: '' }
createServer((q, s) => {
  if (q.method === 'POST') {
    let b = ''
    q.on('data', (d) => (b += d)).on('end', () => {
      visto.eventos.push(JSON.parse(b))
      s.end()
    })
    return
  }
  const path = new URL(q.url, 'http://l').pathname
  if (path === '/detalhes') visto.eventos.push(['*', 'link', ''])
  s.setHeader('content-type', 'text/html; charset=utf-8').end(
    path === '/envio' ? envio : path === '/detalhes' ? '<title>Detalhes</title><h1>Detalhes</h1>' : page,
  )
}).listen(8765, '127.0.0.1')
export const got = (k, v) =>
  until(
    () =>
      visto.eventos.some(
        (e) =>
          (e[0] === visto.pagina || e[0] === '*') && e[1] === k && (v === undefined || e[2] === v),
      ),
    1500,
  )
export const lastOf = (k) =>
  visto.eventos.filter((e) => e[0] === visto.pagina && e[1] === k).at(-1)?.[2]

export const T = (label, text, role = 'AXTextField') => ({
  action: 'type',
  role,
  label,
  text,
})
export const K = (keys, extra = {}) => ({ action: 'keys', keys, ...extra })
export const C = (role, label, action = 'click') => ({ action, role, label })
export const FRASE = 'João não vê a ação às três: coração, você, pôr, ç Ç'
export const PASTA = process.env.HOME + '/Documents/Prova'
export const site = async () => {
  visto.pagina = String(Date.now())
  await frente(CHROME, 'http://127.0.0.1:8765/?c=' + visto.pagina)
  await until(() => visto.eventos.some((e) => e[0] === visto.pagina), 8000)
  await wait(500)
}
export const abreEnvio = async (mais = '') => {
  visto.pagina = String(Date.now())
  await frente(CHROME, 'http://127.0.0.1:8765/envio?c=' + visto.pagina + mais)
  await until(() => visto.eventos.some((e) => e[0] === visto.pagina), 8000)
  await wait(500)
}
export const nota = async () => {
  await frente(NOTAS)
  for (let i = 0; i < 3 && olho('aperta', NOTAS, 'Cancelar') === 'true'; i++) await wait(700)
}
export const textoNota = () =>
  ver(NOTAS)
    .filter((n) => n.role === 'AXTextArea')
    .map((n) => n.value ?? '')
    .join('|')
export const pasta = async (n = 0) => {
  rmSync(PASTA, { recursive: true, force: true })
  mkdirSync(PASTA + '/Destino', { recursive: true })
  for (const f of ['ação.txt', 'zebra.txt']) writeFileSync(PASTA + '/' + f, f)
  // Finder adds this icon to every window it describes.
  writeFileSync(process.env.HOME + '/Desktop/solto.txt', 'solto')
  for (let i = 0; i < n; i++) writeFileSync(PASTA + '/m' + String(i).padStart(2, '0') + '.txt', '')
  olho('fecha', FINDER)
  await wait(400)
  sh('/usr/bin/open', PASTA)
  await until(() => olho('frente') === FINDER)
  await wait(1500)
}
export const vista = async (nome) => {
  sh('/usr/bin/defaults', 'write', 'com.apple.finder', 'FXPreferredViewStyle', nome)
  sh('/usr/bin/killall', 'Finder')
  await wait(4000)
}
export const finderSel = () =>
  ver(FINDER)
    .filter((n) => n.sel === '1')
    .map((n) => n.value ?? n.title ?? n.desc ?? '')
