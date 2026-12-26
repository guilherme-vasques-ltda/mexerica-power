// Disposable Mac or Windows: installs the final package, checked by its SHA-256, starts the frozen server on this
// same machine with made-up data, signs in a new account and walks the new navigation: Berga in the middle and beside a Bot, pin, drafts, topic tabs, the new tab page and a restart. EXE_LOCAL uses an app already on this machine instead of the package.
// Uses no secret, signs with no certificate and publishes nothing.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, openSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
const PACOTE = JSON.parse(readFileSync(new URL('./pacote.json', import.meta.url), 'utf8'))
const SERVER = process.env.SRV_SHA ?? PACOTE.servidor
if (!/^[0-9a-f]{40}$/.test(SERVER ?? '')) throw new Error('pacote.json needs servidor, the full SHA of the server')
const linux = process.platform === 'linux', win = process.platform === 'win32'
const root = process.cwd(), desktop = path.join(root, 'apps/desktop'), tmp = process.env.RUNNER_TEMP
const out = path.resolve(process.argv[process.argv.indexOf('--saida') + 1]); mkdirSync(out, { recursive: true })
const began = Date.now(), lines = []
const say = (...a) => { const t = `[${Math.round((Date.now() - began) / 1000)}s] ${a.join(' ')}`; console.log(t); lines.push(t); writeFileSync(path.join(out, 'resumo.txt'), lines.join('\n') + '\n') }
const env0 = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false', NODE_OPTIONS: '--max-old-space-size=8192' }
const run = (c, a, cwd = root) => execFileSync(c, a, { cwd, stdio: 'inherit', env: env0, shell: win })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
say(`source ${execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()} on ${process.platform} ${process.arch}`)
const pronto = 'final package'
const P = PACOTE[win ? 'win' : linux ? 'linux' : 'mac']
if (win) run('git', ['config', 'core.longpaths', 'true'])
if (!process.env.EXE_LOCAL) { run('npm', ['install', '--global', 'bun@1.4.5']); run('npm', ['install', '--global', '@anthropic-ai/claude-code']) }
const drv = path.join(tmp, 'drv'); mkdirSync(drv, { recursive: true }); run('npm', ['init', '-y'], drv); run('npm', ['install', '--silent', 'playwright-core@1.65.0'], drv)
const srv = process.env.SRV_DIR ?? path.join(tmp, 'srv')
if (!process.env.SRV_DIR) { run('git', ['fetch', '--quiet', '--depth', '1', 'origin', SERVER]); run('git', ['worktree', 'add', '--quiet', '--no-checkout', '--detach', srv, SERVER]); run('git', ['sparse-checkout', 'disable'], srv); run('git', ['checkout', '--quiet', '--detach', SERVER], srv) }
say('server source', process.env.SRV_NAME ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: srv, encoding: 'utf8' }).trim())
const backend = path.join(srv, 'apps/backend')
const BUN = win ? path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8', shell: true }).trim(), 'bun/bin/bun.exe') : execFileSync('which', ['bun'], { encoding: 'utf8' }).trim()
const read = (c, a, cwd) => execFileSync(c, a, { cwd, encoding: 'utf8', env: serverEnv })
run('bun', ['install', '--frozen-lockfile'], backend)
const MV = '8.0.32', pack = linux ? `mongodb-linux-x86_64-ubuntu2404-${MV}` : win ? `mongodb-windows-x86_64-${MV}` : `mongodb-macos-arm64-${MV}`
const url = linux ? `https://fastdl.mongodb.org/linux/${pack}.tgz` : win ? `https://fastdl.mongodb.org/windows/${pack}.zip` : `https://fastdl.mongodb.org/osx/${pack}.tgz`
const file = path.join(tmp, win ? 'm.zip' : 'm.tgz'); execFileSync('curl', ['-fsSL', '-o', file, url])
const mdir = path.join(tmp, 'mongo'); mkdirSync(mdir); execFileSync(win ? 'C:\\Windows\\System32\\tar.exe' : 'tar', ['-xf', file, '-C', mdir])
const mongod = path.join(mdir, readdirSync(mdir)[0], 'bin', win ? 'mongod.exe' : 'mongod')
const data = path.join(tmp, 'db'); mkdirSync(data)
spawn(mongod, ['--dbpath', data, '--replSet', 'rs0', '--bind_ip', '127.0.0.1', '--port', '27099'], { stdio: ['ignore', openSync(path.join(out, 'mongo.log'), 'w'), 'ignore'] })
await wait(8000)
const MONGO = 'mongodb://127.0.0.1:27099/?replicaSet=rs0', secret = randomBytes(32).toString('hex')
const serverEnv = { ...process.env, NODE_ENV: 'development', PORT: '3900', MONGODB_URI: MONGO, MONGODB_DB: 'nuphos', MEXERICA_JWT_SECRET: secret, NUPHOS_JWT_SECRET: secret, MEXERICA_AUTH_BASE_URL: 'http://localhost:3900', NUPHOS_AUTH_BASE_URL: 'http://localhost:3900', NUPHOS_LOCAL_STACK: 'true', NUPHOS_DEV_EMAIL_OTP_LOG: 'true', ATLAS_REDIS_ENABLED: 'false', CLIENT_IP_SOURCE: 'socket', MEXERICA_BOT_STORAGE: 'true', MEXERICA_BOT_STORAGE_SHARED: 'true', MEXERICA_BOT_STORAGE_DIR: path.join(tmp, 'arquivos'), MEXERICA_DRIVE_SERVER_DISK: 'true' }
read(BUN, ['-e', `const { MongoClient } = await import('mongodb'); const c = await new MongoClient('mongodb://127.0.0.1:27099/?directConnection=true').connect(); await c.db('admin').command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27099' }] } }); await c.close()`], backend)
await wait(8000)
const sl = openSync(path.join(out, 'servidor.log'), 'w')
let servidor
const ligar = async () => {
  servidor = spawn(BUN, ['run', 'src/index.ts'], { cwd: backend, env: serverEnv, stdio: ['ignore', sl, sl] })
  for (let i = 0; i < 90; i++) { await wait(2000); const ok = await fetch('http://localhost:3900/health/ready').then((r) => (r.ok ? r.text() : ''), () => ''); if (ok) return ok }
  return ''
}
const up = await ligar()
say('server', (process.env.SRV_NAME ?? SERVER).slice(0, 10), up || 'NOT READY')
if (!up) process.exit(1)
const admin = (...a) => read(BUN, ['scripts/nuphos-admin.ts', ...a], backend)
const EMAIL = 'ana@example.com', boot = admin('bootstrap', '--email', EMAIL, '--team', 'Equipe')
const madeAt = Date.now()
const USERID = /^User \S+ \(([^)]*)\)/m.exec(boot)[1], TEAM = /team ".*" \(([^)]*)\)/.exec(boot)[1]
if (process.env.SO_SERVIDOR) { say('server only'); process.exit(0) }

let exe = process.env.EXE_LOCAL
if (!exe && !P?.url) {
  // No package yet: builds the app of this commit, unsigned, to try the steps on this system.
  say('no package in pacote.json: building this commit without a signature')
  const built = path.join(srv, 'apps/desktop') // the checkout of the workflow has only the scripts
  run('npm', ['install', '--global', 'pnpm@12.11.2'])
  if (!win && spawnSync('go', ['version']).status !== 0) run('brew', ['install', 'go'])
  run('pnpm', ['install', '--frozen-lockfile'], built)
  run('node', ['local-runtime/prepare.mjs', '--targets', win ? 'win32-x64' : 'darwin-arm64', '--require'], built)
  run('pnpm', ['exec', 'vite', 'build'], built)
  run('pnpm', win ? ['exec', 'electron-builder', '--win', 'dir', '--x64', '--publish', 'never'] : ['exec', 'electron-builder', '--mac', 'dir', '--arm64', '--publish', 'never', '--config.mac.identity=-', '--config.mac.hardenedRuntime=false', '--config.mac.notarize=false'], built)
  if (win) exe = path.join(built, 'release/win-unpacked/Mexerica.exe')
  else { execFileSync('ditto', [path.join(built, 'release/mac-arm64/Mexerica.app'), '/Applications/Mexerica.app']); exe = '/Applications/Mexerica.app/Contents/MacOS/Mexerica' }
  say('built', exe)
}
if (!exe) {
  const pkg = path.join(tmp, P.name); execFileSync('curl', ['-fsSL', '--retry', '3', '-o', pkg, P.url])
  const sum = createHash('sha256').update(readFileSync(pkg)).digest('hex')
  say('package', P.name, sum === P.sha256 ? 'sha256 ok' : `WRONG sha256 ${sum}`); if (sum !== P.sha256) process.exit(1)
  if (win) { say('installer exit', String(spawnSync(pkg, ['/S']).status)); exe = path.join(process.env.LOCALAPPDATA, 'Programs/Mexerica/Mexerica.exe') }
  else if (linux) { execFileSync('chmod', ['+x', pkg]); execFileSync(pkg, ['--appimage-extract'], { cwd: tmp, stdio: 'ignore' }); exe = path.join(tmp, 'squashfs-root/AppRun') }
  else { execFileSync('ditto', ['-x', '-k', pkg, '/Applications']); { const ro = spawnSync('arch', ['-x86_64', '/usr/bin/true']).status === 0 ? 'present' : 'installed, exit ' + spawnSync('softwareupdate', ['--install-rosetta', '--agree-to-license']).status; say('rosetta', ro, spawnSync('lipo', ['-archs', '/Applications/Mexerica.app/Contents/MacOS/Mexerica'], { encoding: 'utf8' }).stdout.trim()) }; exe = '/Applications/Mexerica.app/Contents/MacOS/Mexerica'; const sp = spawnSync('spctl', ['-a', '-vv', '/Applications/Mexerica.app'], { encoding: 'utf8' }); say('gatekeeper', String(sp.status), (sp.stderr ?? '').replace(/\s+/g, ' ').slice(0, 160)) }
}
const { isolatedEnvironment } = await import(new URL('../smoke-cdp.mjs', import.meta.url))
const { chromium } = createRequire(drv + path.sep)('playwright-core')
const T = JSON.parse(readFileSync(path.join(srv, 'apps/desktop/src/i18n/locales/pt-BR.json'), 'utf8'))
const t = (k, v = {}) => Object.entries(v).reduce((x, [a, b]) => x.replaceAll(`{${a}}`, b), T[k] ?? k)
const log = openSync(path.join(out, 'app.log'), 'w'), results = new Map()
const check = (n, ok, what) => { say(`${ok ? 'PASS' : 'FAIL'} step ${n}: ${what}`); results.set(n, (results.get(n) ?? true) && Boolean(ok)) }
const cedo = setTimeout(() => { if (!win && !linux) spawnSync('screencapture', ['-x', path.join(out, 'parou.png')]); say('STOPPED after 20 minutes'); process.exit(1) }, 2_000_000)
const until = async (f, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await f().catch(() => false); if (v || Date.now() > end) return v; await wait(300) } }

/** One person on this machine: a home and a profile of their own. */
async function person(name, port) {
  const home = path.join(tmp, `mexerica-smoke-${name}`); mkdirSync(home, { recursive: true })
  const { env, profile } = await isolatedEnvironment(realpathSync(home), process.env, process.platform)
  env.MEXERICA_API_URL = 'http://localhost:3900'
  if (linux) env.DBUS_SESSION_BUS_ADDRESS = process.env.DBUS_SESSION_BUS_ADDRESS
  if (!win && !linux) {
    mkdirSync(path.join(env.HOME, 'Library/Keychains'), { recursive: true }); mkdirSync(path.join(env.HOME, 'Library/Preferences'), { recursive: true })
    const kc = path.join(env.HOME, 'Library/Keychains/login.keychain-db')
    for (const a of [['create-keychain', '-p', '', kc], ['list-keychains', '-d', 'user', '-s', kc], ['default-keychain', '-d', 'user', '-s', kc], ['unlock-keychain', '-p', '', kc], ['set-keychain-settings', kc]]) spawnSync('security', a, { env })
  }
  const flags = [`--user-data-dir=${profile}`, ...(linux ? ['--no-sandbox', '--password-store=gnome-libsecret'] : [])]
  const me = { name, env, flags }
  me.open = async () => {
    port += 10 // an engine left by the last run may still hold the old port
    me.child = spawn(exe, [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1', ...flags], { stdio: ['ignore', log, log], env, detached: linux })
    let browser; me.page = undefined
    for (let i = 0; i < 420 && !browser; i++) { if (i === 30 || i === 120) { spawnSync('screencapture', ['-x', path.join(out, `abre-${i}.png`)]); say('still opening', String(i), 'exit', String(me.child.exitCode), String(me.child.signalCode), spawnSync('bash', ['-c', 'ps -axo pid,etime,time,command | grep -i mexerica.app | grep -v grep | cut -c1-150 | head -8; uptime'], { encoding: 'utf8' }).stdout.replace(/\n/g, ' ; ')) } await wait(1000); browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 5000 }).catch(() => null) }
    if (!browser) spawnSync('bash', ['-c', `cp -r ~/Library/Logs/DiagnosticReports ${out}/ 2>/dev/null`]); say('devtools', browser ? 'up' : 'never'); if (!browser) throw new Error(`${name}: no devtools`)
    for (let i = 0; i < 60 && !me.page; i++) { me.page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools')); await wait(500) }
    me.page.setDefaultTimeout(150000); me.browser = browser
  }
  me.close = async () => {
    // Quits the way a person does, so what the app was saving gets saved.
    await wait(1500); const gone = new Promise((ok) => me.child.once('exit', () => ok(true)))
    await Promise.race([wait(4000), me.browser?.newBrowserCDPSession().then((c) => c.send('Browser.close')).catch(() => {})])
    say(me.name, 'quit by itself:', String(me.child.exitCode !== null || (await Promise.race([gone, wait(15000).then(() => false)]))))
    if (win) spawnSync('taskkill', ['/pid', String(me.child.pid), '/T', '/F']); else if (linux) { try { process.kill(-me.child.pid, 'SIGTERM') } catch {} } else me.child.kill('SIGTERM')
    await wait(5000)
  }
  me.text = async () => (await me.page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ')
  me.shot = (n) => me.page.screenshot({ path: `${out}/${name}-${n}.png` }).catch(() => {})
  me.signIn = async (email, madeAt) => {
    const { page } = me
    await page.locator('input[type=email]').waitFor({ timeout: 400000 }); say('sign-in screen shown'); await page.evaluate(() => localStorage.setItem('nuphos.locale', 'pt-BR')); await page.reload(); await wait(3000); await page.locator('input[type=email]').waitFor({ timeout: 400000 })
    await wait(Math.max(0, 65000 - (Date.now() - madeAt)))
    await page.locator('input[type=email]').fill(email); await page.keyboard.press('Enter')
    await page.locator('input[placeholder="000000"]').waitFor()
    await page.locator('input[placeholder="000000"]').fill(admin('sign-in-code', '--email', email).match(/\b\d{6}\b/)[0])
    await until(async () => (await page.getByText('Aceitar e continuar').count()) || (await page.locator('[data-app-rail]').count()), 200000); await wait(8000)
    if (await page.getByText('Aceitar e continuar').count()) { for (const b of await page.locator('[role=checkbox]').all()) await b.click(); await page.getByText('Aceitar e continuar').click() }
    const ok = await until(async () => (await page.locator('[data-app-rail]').count()) > 0, 200000)
    say(name, 'signed in:', ok ? 'WORKSPACE' : (await me.text()).slice(0, 300)); if (!ok) throw new Error(`${name} did not get in`)
  }
  return me
}


// A made-up site with made-up accounts, on this machine only. The session cookie lasts, so a restart must keep it.
const http = await import('node:http'); const SITE = 'http://127.0.0.1:4811', ACCOUNTS = { 'conta-pessoal': 'senha-ficticia-1', 'conta-trabalho': 'senha-ficticia-2', 'conta-do-bot': 'senha-ficticia-3' }
http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
  const who = /quem=([\w-]+)/.exec(q.headers.cookie ?? '')?.[1], page = (x) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<!doctype html><title>Loja de teste</title><body style="font:20px sans-serif;margin:40px">${x}`) }
  if (q.url === '/entrar' && q.method === 'POST') { const f = new URLSearchParams(b); if (ACCOUNTS[f.get('u')] !== f.get('s')) return page('<p>Senha errada</p>'); r.writeHead(303, { location: '/', 'set-cookie': `quem=${f.get('u')}; Max-Age=864000; Path=/; HttpOnly` }); return r.end() }
  if (q.url === '/favicon.ico') { r.writeHead(404); return r.end() }
  page(who ? `<h1>Conta ${who}</h1><button onclick="document.body.insertAdjacentHTML('beforeend','<p>Pedido anotado</p>')">Anotar pedido</button>` : '<h1>Sem conta</h1><form method="post" action="/entrar"><input name="u" aria-label="Usuario"><input name="s" type="password" aria-label="Senha"><button>Entrar</button></form>')
}) }).listen(4811, '127.0.0.1')
const ia = await import(new URL('./ia.mjs', import.meta.url)); await ia.serve(18999); say('fake AI and fake site up')
const ana = await person('ana', 9301); let quem = ana
const p = () => ana.page
/** Runs code inside the web page of the tab on screen. */
const guest = (code, partition) => p().evaluate(([c, own]) => { const w = [...document.querySelectorAll('webview')].find((x) => own ? x.partition === own : ((r) => r.width > 50 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === x)(x.getBoundingClientRect())); if (!w) return null; return Promise.race([w.executeJavaScript(c), new Promise((ok) => setTimeout(() => ok(null), 5000))]) }, [code, partition])
const guests = () => p().evaluate(() => [...document.querySelectorAll('webview')].map((w) => ({ partition: w.partition, url: w.getURL?.(), seen: ((r) => r.width > 50 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === w)(w.getBoundingClientRect()) })))
const guestText = async (partition) => String((await guest('document.body.innerText', partition).catch(() => '')) ?? '')
const enter = async (u) => { await guest(`document.querySelector('[name=u]').value=${JSON.stringify(u)};document.querySelector('[name=s]').value=${JSON.stringify(ACCOUNTS[u])};document.forms[0].requestSubmit();1`); return until(async () => (await guestText()).includes(`Conta ${u}`)) }
/** Answers the app's own question window: its buttons, left to right, end at the right edge. */
const answer = async (which = 'confirm') => {
  const end = Date.now() + 15000
  while (Date.now() < end) {
    const d = ana.browser.contexts().flatMap((c) => c.pages()).find((x) => x.url().startsWith('data:text/html'))
    if (d) { const words = (await d.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' '); await d.locator(`form[action$="/${which}"] button`).click({ timeout: 4000 }).catch(() => {}); return words || 'answered' }
    await wait(300)
  }
  return ''
}

if (process.env.SONDA) {
  const { existsSync, rmSync } = await import('node:fs'); let bot
  await ana.open(); await ana.signIn(EMAIL, madeAt); say('SONDA ready')
  for (;;) { await wait(500); if (!existsSync('/tmp/sonda.js')) continue; const code = readFileSync('/tmp/sonda.js', 'utf8'); rmSync('/tmp/sonda.js')
    try { const r = await new (Object.getPrototypeOf(async () => {}).constructor)('k', `with(k){${code}}`)({ ana, p, t, say, wait, until, guest, guests, guestText, enter, answer, SITE, TEAM, USERID, ia, page: p(), spawnSync, admin }); writeFileSync('/tmp/sonda.out', JSON.stringify(r ?? null, null, 1)) } catch (e) { writeFileSync('/tmp/sonda.out', 'ERR ' + String(e.stack).slice(0, 1500)) } }
}
const STEPS = { 1: 'Berga in the middle when nothing else is open', 2: 'Berga beside the Bot, two separate conversations', 3: 'drafts kept when the panel closes', 4: 'pin follows navigation, expand goes to the middle', 5: 'topic tabs of a Bot', 6: 'new tab page', 7: 'kept after a restart' }
const step = async (n, f) => { say(`-- step ${n}: ${STEPS[n]}`); try { await f() } catch (e) { check(n, false, String(e).slice(0, 400)); await ana.shot(`erro-${n}`) } }
const side = () => p().locator('[data-berga-companion]')
const main = () => p().locator('.atlas-composer[contenteditable="true"]:visible:not([data-berga-companion] *)').first()
const berga = () => side().locator('.atlas-composer[contenteditable="true"]:visible').first()
const row = () => p().locator('[data-berga-row] button').first()
const rail = () => p().locator(`nav[aria-label="${t('Conversations with this Bot')}"]`).filter({ visible: true }).last()
const names = () => rail().locator('button:has(bdi)').evaluateAll((x) => x.map((b) => b.querySelector('bdi').textContent + (b.getAttribute('aria-current') ? '*' : '')))
const sideText = async () => (await side().innerText()).replace(/\s+/g, ' ')
// Only the middle column: the list on the left repeats the last message of each Bot.
const mainText = async () => (await main().evaluate((x) => { let e = x; while (e.parentElement && !e.parentElement.querySelector('[data-berga-row],[data-berga-companion]')) e = e.parentElement; return e.innerText })).replace(/\s+/g, ' ')
// On a small screen a notice or the Berga panel covers part of the message box, so press its left end.
const press = (box) => box.click({ position: { x: 24, y: 12 } })
const send = async (box, words) => { await press(box); await p().keyboard.type(words); await p().keyboard.press('Enter') }
const openBot = async () => { await p().getByText('Prova', { exact: true }).first().click(); await wait(6000) }
const skip = async () => { const b = p().getByRole('button', { name: 'Pular guia' }); if (await b.count()) { await b.last().click(); await wait(1500) } }
const native = (n) => { if (!win && !linux) spawnSync('screencapture', ['-x', path.join(out, `tela-${n}.png`)]) }
try {
  await ana.open(); say('app open'); await ana.signIn(EMAIL, madeAt)
  await p().evaluate(() => window.api.localRuntimeSetCustomProvider('claude-code', { baseUrl: 'http://127.0.0.1:18999', apiKey: 'chave-ficticia-de-teste-0001', models: ['claude-sonnet-5-6'] }))
  await p().evaluate(() => window.api.localRuntimeAdopt('claude-code').catch(String))
  say('computer online:', String(await until(async () => /"connection":"(online|connected)"/.test(JSON.stringify(await p().evaluate(() => window.api.localRuntimeGetState()))), 60000))); await wait(5000)
  say('window:', await p().evaluate(() => `${innerWidth}x${innerHeight}`))
  await step(1, async () => {
    await row().click(); await wait(8000); await skip()
    check(1, (await side().count()) === 0, 'no side panel'); check(1, await main().isVisible(), 'the conversation with Berga is in the middle')
    await send(main(), 'PERGUNTA-1 ao Berga'); check(1, await until(async () => (await mainText()).includes('RESPOSTA-1 da IA'), 90000), 'Berga answered there'); await ana.shot('1'); native('1')
  })
  const bot = await p().evaluate((team) => window.api.agentCreateBot(team, { title: 'Prova', locale: 'pt-BR' }), TEAM); say('bot made:', String(!!bot.sessionId)); await wait(2000)
  await p().reload(); await wait(9000); await openBot()
  await step(2, async () => {
    await row().click(); await wait(6000); await skip()
    check(2, (await side().count()) === 1, 'Berga opened beside the Bot'); check(2, (await sideText()).includes('RESPOSTA-1 da IA'), 'it is the same conversation as before')
    check(2, await main().isVisible() && await berga().isVisible(), 'both message boxes are on screen')
    await send(main(), 'PERGUNTA-2 ao Bot'); check(2, await until(async () => (await mainText()).includes('RESPOSTA-2 da IA'), 90000), 'the Bot answered in the middle')
    await send(berga(), 'PERGUNTA-3 ao Berga'); check(2, await until(async () => (await sideText()).includes('RESPOSTA-3 da IA'), 90000), 'Berga answered in the panel')
    const a = await mainText(), b = await sideText(); check(2, !/PERGUNTA-3|RESPOSTA-3/.test(a) && !/PERGUNTA-2|RESPOSTA-2/.test(b), 'nothing of one conversation shows in the other'); await ana.shot('2'); native('2')
  })
  await step(3, async () => {
    await press(main()); await p().keyboard.type('rascunho do Bot'); await press(berga()); await p().keyboard.type('rascunho do Berga'); await wait(1500)
    const free = await side().getByRole('button', { name: t('Collapse'), exact: true }).evaluate((b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') === b }); say(free ? 'the Collapse button of the panel is free' : 'KNOWN: on this small window another button covers Collapse of the panel; using the one in the list')
    if (free) await side().getByRole('button', { name: t('Collapse'), exact: true }).click(); else await row().click(); await wait(1500); check(3, (await side().count()) === 0, 'the panel closed'); check(3, (await main().innerText()).includes('rascunho do Bot'), 'the Bot draft stayed')
    await row().click(); await wait(5000); check(3, (await berga().innerText()).includes('rascunho do Berga'), 'the Berga draft came back')
    await press(berga()); await p().keyboard.press('Escape'); await wait(1500); check(3, (await side().count()) === 0, 'Esc closes the panel'); await row().click(); await wait(4000); await ana.shot('3')
  })
  await step(4, async () => {
    await side().getByRole('button', { name: t('Pin chat'), exact: true }).click(); await wait(800)
    await p().getByRole('button', { name: 'Drive', exact: true }).first().click(); await wait(5000); check(4, (await side().count()) === 1, 'pinned: still there in Drive'); check(4, (await berga().innerText()).includes('rascunho do Berga'), 'with its draft'); await ana.shot('4'); native('4')
    await side().getByRole('button', { name: t('Unpin chat'), exact: true }).click(); await wait(800); await p().getByRole('button', { name: 'Notas', exact: true }).first().click(); await wait(4000); check(4, (await side().count()) === 0, 'unpinned: gone on the next page')
    await p().getByRole('button', { name: 'Bots', exact: true }).first().click(); await wait(3000); await openBot(); await row().click(); await wait(5000)
    await side().getByRole('button', { name: t('Expand'), exact: true }).click(); await wait(5000); check(4, (await side().count()) === 0 && (await mainText()).includes('RESPOSTA-3 da IA'), 'expand takes Berga to the middle'); check(4, (await main().innerText()).includes('rascunho do Berga'), 'with its draft')
  })
  await step(5, async () => {
    await openBot(); const plus = () => rail().getByRole('button', { name: t('Start blank'), exact: true }); say('tabs:', JSON.stringify(await names()))
    await plus().click(); await wait(6000); await send(main(), 'PERGUNTA-4 no assunto'); check(5, await until(async () => (await mainText()).includes('RESPOSTA-4 da IA'), 90000), 'a new topic answers'); check(5, !(await mainText()).includes('RESPOSTA-2 da IA'), 'without the main conversation')
    await plus().click(); await wait(6000); await send(main(), 'PERGUNTA-5 no outro'); check(5, await until(async () => (await mainText()).includes('RESPOSTA-5 da IA'), 90000), 'a second topic answers')
    const n = await names(); say('tabs:', JSON.stringify(n)); check(5, n.length === 3 && n[0] === t('Main|topic tab') && n[2].endsWith('*'), 'the main tab comes first, the new one is selected'); await ana.shot('5'); native('5')
    await rail().locator('button:has(bdi)').first().click(); await wait(5000); check(5, (await mainText()).includes('RESPOSTA-2 da IA'), 'back in the main conversation')
    await rail().locator('button[aria-current]').focus(); await p().keyboard.press('ArrowRight'); await wait(5000); check(5, (await names())[1]?.endsWith('*'), 'the right arrow goes to the next tab')
    await rail().getByRole('button', { name: new RegExp(`^${t('Archive')} · `) }).first().click(); await wait(5000); const after = await names(); say('tabs:', JSON.stringify(after)); check(5, after.length === 2, 'closing a topic takes its tab away')
    await rail().getByRole('button', { name: new RegExp(`^${t('Topics')}`) }).click(); await wait(1500); const pop = p().locator(`[aria-label="${t('Topics')}"]`).last(); await ana.shot('5b')
    const gone = n.slice(1).map((x) => x.replace('*', '')).find((x) => !after.some((y) => y.replace('*', '') === x)); await pop.getByText(gone, { exact: true }).last().click(); await wait(5000); check(5, (await names()).length === 3 && /RESPOSTA-[45] da IA/.test(await mainText()), 'and it reopens with its messages')
  })
  await step(6, async () => {
    const panel = p().getByRole('button', { name: t('Open workspace panel'), exact: true }); if (await panel.count()) { await panel.last().click(); await wait(2500) }
    await p().getByRole('button', { name: t('New tab'), exact: true }).last().click(); await wait(2500); await ana.shot('6'); native('6')
    const words = await ana.text(); check(6, /Avançado/.test(words), 'Advanced is on the new tab page')
    const i = p().getByPlaceholder('Pesquisar destinos ou histórico').last(); await i.fill('127.0.0.1:4811'); await wait(2000); await i.press('Enter'); check(6, await until(async () => (await guestText()).includes('Sem conta'), 20000), 'typing an address opens it in the app browser'); await ana.shot('6b')
  })
  await step(7, async () => {
    await ana.close(); await ana.open(); await until(async () => (await p().locator('[data-app-rail]').count()) > 0, 40000); await wait(7000); await openBot(); const n = await names(); say('tabs:', JSON.stringify(n)); check(7, n.length === 3, 'the topic tabs are back')
    const tab = rail().locator('button:has(bdi)').first(); await tab.click(); await wait(4000); check(7, (await mainText()).includes('RESPOSTA-2 da IA'), 'the conversation is back'); check(7, (await main().innerText()).includes('rascunho do Bot'), 'and so is the draft'); await ana.shot('7'); native('7')
  })
} catch (e) { say('ERR', String(e).slice(0, 500)); await ana.shot('erro') }
clearTimeout(cedo); writeFileSync(path.join(out, 'ia.json'), JSON.stringify({ calls: ia.calls }, null, 1).slice(0, 200000))
say('steps:', [1, 2, 3, 4, 5, 6, 7].map((n) => `${n}=${results.has(n) ? (results.get(n) ? 'pass' : 'FAIL') : 'not run'}`).join(' '))
const ok = [1, 2, 3, 4, 5, 6, 7].every((n) => results.get(n)); if (ok) say('RESULT DONE')
await ana.close().catch(() => {}); process.exit(ok ? 0 : 1)
