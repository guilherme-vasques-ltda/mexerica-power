// Ensaio descartável da transição: 0.183.0 -> 0.185.0 pelo canal antigo, depois canal novo.
import { execFileSync, spawn } from 'node:child_process'
import { createPrivateKey, sign } from 'node:crypto'
import { appendFileSync, createReadStream, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { request as pedir } from 'node:https'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const root = resolve(import.meta.dirname, '..')
const out = process.env.PROVA ?? join(root, '..', 'prova')
const mac = process.platform === 'darwin'
const FEED = mac ? 'latest-mac.yml' : 'latest.yml'
const logs = join(root, 'registros')
mkdirSync(logs, { recursive: true })
const start = Date.now()
const say = (...a) => { const l = `${((Date.now() - start) / 1000).toFixed(0).padStart(4)}s ${a.join(' ')}`; console.log(l); appendFileSync(join(logs, 'ensaio.log'), l + '\n') }
const keys = JSON.parse(readFileSync(join(out, 'chaves.json')))
const S = new URL('../apps/desktop/', import.meta.url)
const { signedMessage } = await import(new URL('electron/mexerica/release-signing.ts', S))
const { signRecovery } = await import(new URL('scripts/mexerica/desktop-feed-recovery-sign.mjs', S))
const key = (k) => createPrivateKey(k.priv)
const signed = (k, path, bytes) => sign(null, signedMessage(path, bytes), key(k)).toString('base64')

const site = { legacy: '0.183.0', novo: '0.185.0', epoch: 0, revoked: false }
const yml = (v) => readFileSync(join(out, v, FEED), 'utf8')
const policy = () => signRecovery({ epoch: site.epoch, publicKey: site.revoked ? null : keys.nova.pub, minVersion: '0.185.0' }, key(keys.antiga), keys.nova.pub, { offlineKey: keys.antiga.pub, bridgeVersion: '0.185.0' })
const announcement = () => {
  const v = site.novo
  const other = `version: ${v}\nfiles:\n  - url: outro-${v}\n    sha512: x\n    size: 1\npath: outro-${v}\nsha512: x\n`
  const payload = Buffer.from(JSON.stringify({ version: v, feeds: Object.fromEntries(['latest-mac.yml', 'latest.yml', 'latest-linux.yml'].map((n) => [n, n === FEED ? yml(v) : other])) }))
  return JSON.stringify({ payload: payload.toString('base64'), signature: signed(keys.nova, 'desktop/releases/current.json', payload) }) + '\n'
}
createServer((q, r) => {
  const path = q.url.split('?')[0].slice(1)
  let status = 200
  const text = (t) => r.writeHead(200).end(t)
  if (path === 'desktop/stable/' + FEED) text(yml(site.legacy))
  else if (path === `desktop/stable/${FEED}.sig`) text(signed(keys.antiga, 'desktop/stable/' + FEED, Buffer.from(yml(site.legacy))) + '\n')
  else if (path === 'desktop/recovery/current.json') text(policy())
  else if (path === 'desktop/releases/current.json') text(announcement())
  else {
    const m = /^desktop\/(?:stable|releases)\/(Mexerica-(\d+\.\d+\.\d+)-[\w.-]+)$/.exec(path)
    const file = m && join(out, m[2], m[1])
    if (!file || !existsSync(file)) { status = 404; r.writeHead(404).end() }
    else {
      const size = statSync(file).size
      const g = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '')
      const a = g ? +g[1] : 0, b = g && g[2] ? Math.min(+g[2], size - 1) : size - 1
      r.writeHead(g ? 206 : 200, { 'content-length': b - a + 1, 'accept-ranges': 'bytes', ...(g && { 'content-range': `bytes ${a}-${b}/${size}` }) })
      createReadStream(file, { start: a, end: b }).pipe(r)
    }
  }
  appendFileSync(join(logs, 'servidor.log'), `${((Date.now() - start) / 1000).toFixed(1)} ${status} ${q.method} /${path}\n`)
}).listen(39200, '127.0.0.1')
const SERVIDOR = process.env.SERVIDOR && new URL(process.env.SERVIDOR)
const ponte = createServer((q, r) => {
  if (!SERVIDOR) return void r.writeHead(503).end()
  const para = pedir({ host: SERVIDOR.host, method: q.method, path: q.url, headers: { ...q.headers, host: SERVIDOR.host } }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r) })
  para.on('error', () => r.destroy()); q.pipe(para)
})
ponte.on('upgrade', (q, socket) => {
  if (!SERVIDOR) return void socket.destroy()
  const para = pedir({ host: SERVIDOR.host, path: q.url, headers: { ...q.headers, host: SERVIDOR.host } })
  para.on('upgrade', (a, s, h) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(a.headers).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n')
    if (h.length) socket.write(h)
    s.pipe(socket).pipe(s); s.on('error', () => socket.destroy()); socket.on('error', () => s.destroy())
  })
  para.on('response', () => socket.destroy()); para.on('error', () => socket.destroy()); para.end()
})
ponte.listen(39100, '127.0.0.1')
const pede = async (acao, email = '') => { const r = await fetch(new URL('/__ensaio/' + acao + '?email=' + encodeURIComponent(email), SERVIDOR)); if (!r.ok) throw new Error(acao + ': ' + (await r.text())); return r.json() }

const appDir = mac ? join(homedir(), 'Applications/Mexerica.app') : join(process.env.LOCALAPPDATA, 'Programs/Mexerica')
const exe = mac ? join(appDir, 'Contents/MacOS/Mexerica') : join(appDir, 'Mexerica.exe')
const data = mac ? join(homedir(), 'Library/Application Support/Mexerica') : join(process.env.APPDATA, 'Mexerica')
const sh = (c, a) => { try { return execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' } }
const installed = () => mac
  ? sh('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(appDir, 'Contents/Info.plist')])
  : sh('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`]).split('.').slice(0, 3).join('.')
const running = () => mac ? sh('pgrep', ['-f', exe]).split('\n').filter(Boolean) : sh('powershell', ['-NoProfile', '-Command', "(Get-Process Mexerica -ErrorAction SilentlyContinue).Id -join ' '"]).split(' ').filter(Boolean)
const until = async (what, f, ms = 60_000) => { const end = Date.now() + ms; for (;;) { const v = await Promise.resolve().then(f).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error('não aconteceu: ' + what); await sleep(1000) } }
const kill = async () => { if (mac) sh('pkill', ['-KILL', '-f', appDir]); else sh('taskkill', ['/F', '/T', '/IM', 'Mexerica.exe']); await sleep(3000) }
const shot = (n) => mac ? sh('screencapture', ['-x', join(logs, n + '.png')]) : sh('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save('${join(logs, n + '.png')}')`])

let port = 39300
async function open(env = {}) {
  const p = ++port
  spawn(exe, [`--remote-debugging-port=${p}`], { env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1', ...env }, detached: true, stdio: ['ignore', openSync(join(logs, `app-${p}.log`), 'a'), openSync(join(logs, `app-${p}.log`), 'a')] }).unref()
  const page = await until('janela do app', async () => (await (await fetch(`http://127.0.0.1:${p}/json`)).json()).find((t) => t.type === 'page' && !t.url.startsWith('devtools')), 120_000)
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  let id = 0
  const wait = new Map()
  ws.onmessage = ({ data: d }) => { const m = JSON.parse(d); wait.get(m.id)?.(m); wait.delete(m.id) }
  const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; wait.set(n, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(() => no(new Error('sem resposta: ' + method)), 20_000).unref() })
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'erro na página'); return r.result.value }
  await until('api do app', () => evaluate('typeof window.api?.updaterGetState === "function"'))
  await sleep(8000)
  return { send, evaluate, state: () => evaluate('window.api.updaterGetState()'), check: () => evaluate('window.api.updaterCheck()').catch(() => {}), close: () => ws.close() }
}
const ready = (app, v) => until(`${v} pronta`, async () => { const s = await app.state(); return s.kind === 'ready' && s.version === v }, 180_000)
const shipitNow = (when) => {
  const cache = join(homedir(), 'Library/Caches/computer.mexerica.desktop.ShipIt')
  say('  instalador', when, '| instalada', installed(), '| app aberto', running().length, '| pedido', sh('plutil', ['-p', join(cache, 'ShipItState.plist')]).replace(/\s+/g, ' '))
  say('  pasta', sh('find', [cache, '-maxdepth', '2']).replaceAll(cache, '').replace(/\n/g, ' '))
  for (const n of sh('find', [cache, '-maxdepth', '1', '-name', 'update.*']).split('\n').filter(Boolean)) say('  pacote', n.split('/').pop(), sh('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(n, 'Mexerica.app/Contents/Info.plist')]))
  say('  registro do instalador', sh('tail', ['-n', '25', join(cache, 'ShipIt_stderr.log')]))
}
const became = (v, ms = 180_000) => until(`instalar ${v}`, () => installed() === v, ms)
const only = (v) => { if (installed() !== v) throw new Error(`esperava ${v} e está ${installed()}`) }
const quit = async (app) => {
  if (mac) sh('osascript', ['-e', 'tell application id "computer.mexerica.desktop" to quit']); else await app.send('Browser.close').catch(() => {})
  await until('app fechar', () => !running().length, 40_000).catch(async () => { say('  não fechou pelo pedido normal; usando Browser.close'); await app.send('Browser.close').catch(() => {}); await until('app fechar', () => !running().length, 40_000) })
}
const IDLE = { NUPHOS_AUTO_UPDATE_IDLE_SECONDS: '30' }
const results = []
const step = async (name, f) => {
  if (process.env.CASOS && !process.env.CASOS.includes(name[0])) return
  say('INÍCIO', name)
  try { await f(); results.push(['PASSOU', name]); say('PASSOU', name) } catch (e) { results.push(['FALHOU', name + ': ' + e.message]); say('FALHOU', name, e.message); shot('falha-' + results.length) }
}
async function install(v) {
  await kill()
  rmSync(join(data, 'mexerica-update-feed.json'), { force: true })
  rmSync(join(data, 'update-restart.json'), { force: true })
  rmSync(appDir, { recursive: true, force: true })
  if (mac) { if (process.env.LIMPAR === 'pasta') rmSync(join(homedir(), 'Library/Caches/computer.mexerica.desktop.ShipIt'), { recursive: true, force: true }); mkdirSync(join(homedir(), 'Applications'), { recursive: true }); execFileSync('ditto', ['-x', '-k', join(out, v, `Mexerica-${v}-arm64.zip`), join(homedir(), 'Applications')]) }
  else execFileSync(join(out, v, `Mexerica-${v}-x64.exe`), ['/S'])
  only(v)
}
const shipit = join(homedir(), 'Library/Caches/computer.mexerica.desktop.ShipIt')
const staging = () => existsSync(shipit) && readdirSync(shipit).some((n) => n.startsWith('update.'))

await step('1. 0.183.0 atualiza para 0.185.0 pelo canal antigo, com o perfil', async () => {
  await install('0.183.0')
  let app = await open()
  await app.evaluate("localStorage.setItem('ensaio-transicao','perfil-da-0.183.0')")
  writeFileSync(join(data, 'marcador-ensaio.txt'), 'de 0.183.0')
  site.legacy = '0.185.0'
  await app.check()
  await ready(app, '0.185.0')
  only('0.183.0')
  await app.evaluate('window.api.updaterInstall()').catch(() => {})
  await became('0.185.0')
  await until('reabrir sozinho', () => running().length)
  await sleep(15_000); shot('1-reaberto')
  await kill()
  app = await open()
  if ((await app.evaluate("localStorage.getItem('ensaio-transicao')")) !== 'perfil-da-0.183.0') throw new Error('perfil da janela perdido')
  if (readFileSync(join(data, 'marcador-ensaio.txt'), 'utf8') !== 'de 0.183.0') throw new Error('pasta do perfil perdida')
  await app.check(); await sleep(5000)
  say('  estado', JSON.stringify(await app.state()))
  if (!readFileSync(join(logs, 'servidor.log'), 'utf8').includes('200 GET /desktop/releases/current.json')) throw new Error('não consultou o canal novo')
  await kill()
})
await step('2. canal novo: reinício pelo botão, 0.185.0 para 0.185.1', async () => {
  if (installed() !== '0.185.0') await install('0.185.0')
  const before = readFileSync(join(logs, 'servidor.log'), 'utf8').length
  const app = await open()
  site.novo = '0.185.1'
  await app.check(); await ready(app, '0.185.1'); only('0.185.0')
  if (mac && staging()) throw new Error('o Squirrel recebeu o pacote antes do pedido')
  await app.evaluate('window.api.updaterInstall()').catch(() => {})
  await became('0.185.1')
  await until('reabrir sozinho', () => running().length)
  if (/desktop\/stable/.test(readFileSync(join(logs, 'servidor.log'), 'utf8').slice(before))) throw new Error('voltou a consultar o canal antigo')
  await sleep(10_000)
})
await step('3. canal novo: reinício sozinho com ninguém usando', async () => {
  site.novo = '0.185.0'; await install('0.185.0')
  const app = await open(IDLE)
  site.novo = '0.185.1'
  await app.check(); await ready(app, '0.185.1')
  await became('0.185.1', 300_000)
  await until('reabrir sozinho', () => running().length)
  await sleep(10_000); shot('3-reaberto')
})
await step('4. baixado e fechado sem pedir reinício: não instala', async () => {
  site.novo = '0.185.1'; await install('0.185.0')
  const app = await open()
  await app.check(); await ready(app, '0.185.1')
  await quit(app); await sleep(20_000)
  only('0.185.0')
})
if (mac) {
  const prepared = async () => {
    site.revoked = false; site.epoch = 0; site.novo = '0.185.1'
    await install('0.185.0')
    const app = await open(IDLE)
    await app.evaluate('window.api.updaterSetAutoInstall(true)')
    await app.check(); await ready(app, '0.185.1')
    await until('Squirrel começar', staging, 300_000)
    await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 })
    await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 })
    await app.evaluate("history.replaceState(history.state,'',location.href)")
    await sleep(15_000)
    if (!running().length || installed() !== '0.185.0') throw new Error('reiniciou mesmo com a pessoa de volta')
    say('  a pessoa voltou e o app ficou aberto;', JSON.stringify(await app.state()))
    await app.evaluate('window.api.updaterSetAutoInstall(false)')
    return app
  }
  await step('5. Mac: pessoa volta depois do preparo; entra na próxima saída', async () => {
    const app = await prepared()
    await quit(app); await became('0.185.1', 60_000).finally(() => shipitNow('caso 5'))
  })
  await step('6. Mac: versão mais nova toma o lugar da preparada', async () => {
    const app = await prepared()
    site.novo = '0.185.2'
    await app.check(); await ready(app, '0.185.2'); await sleep(5000)
    shipitNow('antes de fechar')
    await quit(app)
    for (const s of [10, 30, 60, 120]) { await sleep(s === 10 ? 10_000 : s * 500); shipitNow(`~${s}s depois de fechar`); if (installed() === '0.185.2') break }
    only('0.185.2')
  })
  await step('7. Mac: versão cancelada com o app aberto avisa, e ao abrir consulta de novo', async () => {
    let app = await prepared()
    site.epoch = 1; site.revoked = true
    await app.check()
    await until('aviso de cancelada', async () => (await app.state()).kind === 'withdrawn', 30_000)
    shot('7-aviso')
    await quit(app); await became('0.185.1', 60_000)
    const before = readFileSync(join(logs, 'servidor.log'), 'utf8').length
    app = await open()
    if (!readFileSync(join(logs, 'servidor.log'), 'utf8').slice(before).includes('/desktop/recovery/current.json')) throw new Error('não consultou a política ao abrir')
    const s = await app.state(); say('  ao abrir', JSON.stringify(s))
    if (s.kind === 'ready') throw new Error('ofereceu versão com a chave cancelada')
  })
}
if (SERVIDOR) await step('8. com conta: Conectores, Bot trabalhando, rascunho e reinício na mesma conversa', async () => {
  const { chromium } = await import('playwright-core')
  const { email } = await until('servidor de teste', () => pede('conta'), 180_000)
  site.novo = '0.185.0'; site.revoked = false; site.epoch = 0
  await install('0.185.0')
  let app = await open(IDLE)
  let nav = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  let page = nav.contexts()[0].pages().find((p) => !p.url().startsWith('devtools'))
  page.setDefaultTimeout(40_000)
  const foto = (n) => page.screenshot({ path: join(logs, n + '.png') }).then(() => say('  foto', n), (e) => say('  sem foto', n, e.message))
  const passo = async (n, f) => { try { await f(); say('  ok:', n) } catch (e) { await foto('erro-' + n.replace(/\W+/g, '-').slice(0, 40)); writeFileSync(join(logs, 'pagina.html'), await page.content().catch(() => '')); throw new Error(n + ': ' + e.message.split('\n').slice(0, 3).join(' ')) } }
  await passo('entrar na conta', async () => {
    await page.evaluate(() => localStorage.setItem('nuphos.locale', 'pt-BR')); await page.reload()
    await page.locator('input[type=email]').fill(email); await page.keyboard.press('Enter')
    const campo = page.locator('input[placeholder="000000"]'); await campo.waitFor()
    await campo.fill(await until('código', async () => (await pede('codigo', email)).codigo))
    const docs = page.getByRole('checkbox'); await docs.first().waitFor()
    for (const d of await docs.all()) await d.check()
    await page.getByRole('button', { name: 'Aceitar e continuar' }).click(); await sleep(15_000)
    await foto('8a-entrou')
  })
  const pular = () => page.getByRole('button', { name: 'Pular guia' })
  const conectores = async (n) => {
    await page.getByRole('button', { name: 'Catálogo', exact: true }).click()
    const tela = page.locator('main.plugins-page:visible')
    await tela.getByRole('heading', { name: 'Conectores', exact: true }).waitFor()
    await sleep(3000)
    const antes = await tela.getByRole('button').count()
    await foto(n + '-conectores')
    await tela.getByRole('combobox', { name: 'Pesquisar conectores' }).fill('linear')
    await page.getByRole('option').filter({ hasText: /linear/i }).first().waitFor(); await foto(n + '-busca')
    await page.keyboard.press('Escape'); await tela.getByRole('combobox', { name: 'Pesquisar conectores' }).fill('').catch(() => {})
    say('  Conectores: botões na lista', antes)
  }
  await passo('Conectores: abrir e buscar', () => conectores('8b'))
  await passo('Conectores: fechar o app e abrir de novo', async () => {
    await nav.close().catch(() => {}); await kill()
    app = await open(IDLE)
    nav = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    page = nav.contexts()[0].pages().find((p) => !p.url().startsWith('devtools')); page.setDefaultTimeout(40_000)
    await sleep(8000); await conectores('8c')
  })
  await passo('abrir a conversa com um Bot', async () => {
    await page.getByRole('button', { name: 'Bots', exact: true }).first().click(); await sleep(2000)
    await page.locator(':visible').getByText('Laranjinha', { exact: true }).first().click(); await sleep(4000)
    if (await pular().count()) await pular().click(); await sleep(1500)
    await page.locator('[contenteditable=true]:visible').last().waitFor(); await foto('8d-conversa')
  })
  await passo('computador registrado e livre', () => until('servidor dizer livre', async () => (await pede('estado', email)).idle === true, 120_000))
  // Sem equipe da Apple, o Mac trata cada versão de teste como outro app e pede a senha; aqui as duas ficam liberadas.
  if (mac && process.env.CHAVEIRO) {
    const tmp = join(out, '..', 'app-novo'); mkdirSync(tmp, { recursive: true }); execFileSync('ditto', ['-x', '-k', join(out, '0.185.1', 'Mexerica-0.185.1-arm64.zip'), tmp])
    const marca = (a) => 'cdhash:' + /^CDHash=(\w+)$/m.exec(execFileSync('sh', ['-c', 'codesign -dvvv "$1" 2>&1', 'sh', a], { encoding: 'utf8' }))[1]
    for (const servico of ['computer.mexerica.desktop.session', 'Mexerica Safe Storage'])
      execFileSync('security', ['set-generic-password-partition-list', '-s', servico, '-S', ['apple-tool:', 'apple:', marca(appDir), marca(join(tmp, 'Mexerica.app'))].join(','), '-k', 'ensaio', process.env.CHAVEIRO], { stdio: ['ignore', 'ignore', 'pipe'] })
    say('  ok: chaveiro de teste aceita as duas versões')
    rmSync(tmp, { recursive: true, force: true })
  }
  if ((await pede('ocupar', email)).idle !== false) throw new Error('o servidor não viu o trabalho')
  site.novo = '0.185.1'
  await app.check(); await ready(app, '0.185.1')
  const firme = async (porque, s) => {
    const pid = running().join(','); const fim = Date.now() + s * 1000
    while (Date.now() < fim) { if (installed() !== '0.185.0' || !running().length) throw new Error('reiniciou com ' + porque); await sleep(5000) }
    if ((await app.state()).kind !== 'ready') throw new Error('a versão deixou de estar pronta')
    say('  ok: ficou aberto', s, 's com', porque, '| processos', pid.split(',').length)
  }
  await firme('um Bot trabalhando', 170)
  if ((await pede('estado', email)).idle !== false) throw new Error('o trabalho sumiu no meio da prova')
  const editor = () => page.locator('[contenteditable=true]:visible').last()
  await editor().click(); await page.keyboard.type('Rascunho que ainda não enviei'); await sleep(1500); await foto('8e-rascunho')
  if ((await pede('liberar', email)).idle !== true) throw new Error('o servidor não ficou livre')
  await firme('um texto não enviado', 170)
  await editor().click(); await page.keyboard.press(mac ? 'Meta+A' : 'Control+A'); await page.keyboard.press('Backspace'); await sleep(1500)
  await foto('8f-antes')
  const sessao = () => { const j = JSON.parse(readFileSync(join(data, 'window-session.json'), 'utf8')); return JSON.stringify(j.windows.map((w) => w.surface?.panes)) }
  await sleep(3000); const antes = sessao()
  await nav.close().catch(() => {}); app.close()
  const t0 = Date.now()
  await became('0.185.1', 400_000); say('  instalou sozinho em', Math.round((Date.now() - t0) / 1000), 's')
  const mudou = statSync(join(data, 'window-session.json')).mtimeMs
  await until('reabrir sozinho', () => running().length).catch((e) => { if (mac) shipitNow('sem reabrir'); throw e }); await sleep(30_000); shot('8g-reaberto')
  say('  tela gravada de novo pelo app novo:', statSync(join(data, 'window-session.json')).mtimeMs > mudou)
  if (sessao() !== antes) throw new Error('voltou em outra tela: ' + antes.slice(0, 300) + ' :: ' + sessao().slice(0, 300))
  say('  ok: mesma conversa', antes.slice(0, 200))
  await kill(); app = await open()
  nav = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  page = nav.contexts()[0].pages().find((p) => !p.url().startsWith('devtools')); page.setDefaultTimeout(40_000)
  await sleep(8000); await foto('8h-conversa-na-0.185.1')
  await passo('Conectores na 0.185.1', () => conectores('8i'))
  await nav.close().catch(() => {})
})
await kill()
const text = results.map(([r, n]) => `- ${r}: ${n}`).join('\n')
say('\n' + text)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${process.platform}\n${text}\n`)
process.exit(results.some(([r]) => r === 'FALHOU') ? 1 : 0)
