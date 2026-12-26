// Disposable Mac or Windows: installs the final package, checked by its SHA-256, starts the frozen server on this
// same machine with made-up data, signs in a new account and walks the built-in browser: sign-in, restart, profiles, extensions, live preview and take over. EXE_LOCAL uses an app already on this machine instead of the package.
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
  else { execFileSync('ditto', ['-x', '-k', pkg, '/Applications']); exe = '/Applications/Mexerica.app/Contents/MacOS/Mexerica'; const sp = spawnSync('spctl', ['-a', '-vv', '/Applications/Mexerica.app'], { encoding: 'utf8' }); say('gatekeeper', String(sp.status), (sp.stderr ?? '').replace(/\s+/g, ' ').slice(0, 160)) }
}
const { isolatedEnvironment } = await import(new URL('../smoke-cdp.mjs', import.meta.url))
const { chromium } = createRequire(drv + path.sep)('playwright-core')
const T = JSON.parse(readFileSync(path.join(srv, 'apps/desktop/src/i18n/locales/pt-BR.json'), 'utf8'))
const t = (k, v = {}) => Object.entries(v).reduce((x, [a, b]) => x.replaceAll(`{${a}}`, b), T[k] ?? k)
const log = openSync(path.join(out, 'app.log'), 'w'), results = new Map()
const check = (n, ok, what) => { say(`${ok ? 'PASS' : 'FAIL'} step ${n}: ${what}`); results.set(n, (results.get(n) ?? true) && Boolean(ok)) }
const cedo = setTimeout(() => { if (!win && !linux) spawnSync('screencapture', ['-x', path.join(out, 'parou.png')]); say('STOPPED after 20 minutes'); process.exit(1) }, 1_200_000)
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
    for (let i = 0; i < 60 && !browser; i++) { await wait(1000); browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 5000 }).catch(() => null) }
    if (!browser) throw new Error(`${name}: no devtools`)
    for (let i = 0; i < 60 && !me.page; i++) { me.page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools')); await wait(500) }
    me.page.setDefaultTimeout(20000); me.browser = browser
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
    await page.evaluate(() => localStorage.setItem('nuphos.locale', 'pt-BR')); await page.reload(); await wait(3000)
    await wait(Math.max(0, 65000 - (Date.now() - madeAt)))
    await page.locator('input[type=email]').fill(email); await page.keyboard.press('Enter')
    await page.locator('input[placeholder="000000"]').waitFor()
    await page.locator('input[placeholder="000000"]').fill(admin('sign-in-code', '--email', email).match(/\b\d{6}\b/)[0])
    await wait(8000)
    if (await page.getByText('Aceitar e continuar').count()) { for (const b of await page.locator('[role=checkbox]').all()) await b.click(); await page.getByText('Aceitar e continuar').click() }
    const ok = await until(async () => (await page.locator('[data-app-rail]').count()) > 0, 30000)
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
const ia = await import(new URL('./ia-navegador.mjs', import.meta.url)); await ia.serve(18999); say('fake AI and fake site up')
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
// The extension comes from the public Chrome Web Store; the rest never leaves this machine.
const EXT = 'ddkjiahejlhfcafbddmgiahcphecmpfh'
const STEPS = { 1: 'sign-in in the personal profile', 2: 'profiles kept apart', 3: 'extension in one profile only', 4: 'live preview of the Bot tab', 5: 'take over: the Bot is locked out', 6: 'hand back: the Bot goes on signed in', 7: 'everything kept after a restart' }
const step = async (n, f) => { say(`-- step ${n}: ${STEPS[n]}`); try { await f() } catch (e) { check(n, false, String(e).slice(0, 300)); await ana.shot(`erro-${n}`) } }
const shown = (l) => l.filter({ visible: true }).last()
const openBrowser = async () => {
  const panel = p().getByRole('button', { name: t('Open workspace panel'), exact: true }); if (await panel.count()) { await panel.last().click(); await wait(2000) }
  await p().getByRole('button', { name: t('New tab'), exact: true }).last().click(); await wait(1500)
  const i = p().getByPlaceholder('Pesquisar destinos ou histórico').last(); await i.fill('Naveg'); await wait(1500)
  await p().getByRole('option', { name: /Navegador/ }).or(p().locator('li button', { hasText: 'Navegador' })).first().click(); await shown(p().locator(`input[aria-label="${t('Search or enter URL')}"]`)).waitFor(); await wait(3000)
}
const go = async (u) => { const bar = shown(p().locator(`input[aria-label="${t('Search or enter URL')}"]`)); await bar.fill(u); await bar.press('Enter'); await wait(3500) }
const site = async (want, partition) => { const f = () => guestText(partition); await until(async () => (await f()).includes(want), 15000); return (await f()).split('\n')[0] }
const profiles = async () => { await shown(p().getByRole('button', { name: t('Browser profiles'), exact: true })).click(); const d = p().getByRole('dialog').last(); await d.getByRole('button', { name: t('Temporary'), exact: true }).last().waitFor(); await wait(800); return d }
const use = async (name) => { const d = await profiles(); await d.getByRole('button', { name, exact: true }).first().click(); await wait(4000); await go(SITE + '/') }
const onScreen = async () => (await guests()).find((g) => g.seen)?.partition
const extensions = () => p().evaluate(async () => { const o = {}; for (const w of document.querySelectorAll('webview')) o[w.partition] = await window.api.browserExtensions(w.getWebContentsId()).then((x) => x && x.map((e) => ({ name: e.name, version: e.version, off: !!e.disabled, error: e.error })), String); return o })
const askBot = async (words, reply) => { const box = p().getByRole('textbox', { name: 'Message' }).last(); await box.click(); await p().keyboard.type(words); await p().keyboard.press('Enter'); return until(async () => reply.exec(await ana.text())?.[0], 60000) }
const card = () => p().getByRole('region', { name: t('Bot browser') }).last()
const openBot = async () => { await p().getByText('Prova', { exact: true }).first().click(); await wait(6000) }
const saved = {}
try {
  await ana.open(); say('app open'); await ana.signIn(EMAIL, madeAt)
  await p().evaluate(() => window.api.localRuntimeSetCustomProvider('claude-code', { baseUrl: 'http://127.0.0.1:18999', apiKey: 'chave-ficticia-de-teste-0001', models: ['claude-sonnet-5-6'] }))
  await p().evaluate(() => window.api.localRuntimeAdopt('claude-code').catch(String))
  say('computer online:', String(await until(async () => /"connection":"(online|connected)"/.test(JSON.stringify(await p().evaluate(() => window.api.localRuntimeGetState()))), 60000))); await wait(5000)
  const bot = await p().evaluate((team) => window.api.agentCreateBot(team, { title: 'Prova', locale: 'pt-BR' }), TEAM); say('bot made:', String(!!bot.sessionId)); await wait(2000)
  await p().reload(); await wait(9000); await openBot()
  await step(1, async () => {
    await openBrowser(); await go(SITE + '/'); check(1, (await site('Sem conta')) === 'Sem conta', 'the page opens signed out')
    check(1, await enter('conta-pessoal'), 'signed in with the made-up personal account'); saved.personal = await onScreen(); await ana.shot('1')
  })
  await step(2, async () => {
    const d = await profiles(); await d.getByLabel(t('Name')).fill('Trabalho'); await d.getByRole('button', { name: t('Create'), exact: true }).click(); await wait(4000); await go(SITE + '/')
    check(2, (await site('Sem conta')) === 'Sem conta', 'a new profile starts signed out'); check(2, await enter('conta-trabalho'), 'signed in with another account there'); saved.work = await onScreen()
    check(2, saved.work && saved.work !== saved.personal, 'each profile has its own storage')
    await use(t('Personal')); check(2, (await site('conta-pessoal')).includes('conta-pessoal'), 'back in the personal profile: still the personal account')
    const e = await profiles(); await e.getByRole('button', { name: t('Temporary'), exact: true }).last().click(); await wait(4000); await go(SITE + '/')
    check(2, (await site('Sem conta')) === 'Sem conta', 'the temporary profile starts signed out'); const tmpp = await onScreen(); check(2, tmpp && !tmpp.startsWith('persist:'), 'the temporary profile is not stored on disk'); await ana.shot('2')
  })
  await step(3, async () => {
    await use('Trabalho'); await go(`https://chromewebstore.google.com/detail/ublock-origin-lite/${EXT}`); await wait(5000)
    // In Europe, Google first asks about cookies on a page of its own.
    const cookies = await guest(`(() => { if (location.host !== 'consent.google.com') return ''; const b = [...document.querySelectorAll('button')].find((x) => /reject all|recusar|rejeitar/i.test(x.innerText) && x.getBoundingClientRect().width > 0); b?.click(); return b ? 'refused' : 'no button' })()`); if (cookies) { say('cookie page:', cookies); await wait(9000) }
    await p().getByRole('button', { name: /^Adicionar ao (Mexerica|Nuphos)$/ }).last().click(); say('question:', (await answer('confirm')).slice(0, 220))
    const has = async (k) => { const x = (await extensions())[saved[k]]; return Array.isArray(x) ? x : [] }
    await until(async () => (await has('work')).length > 0, 60000); const w = await has('work'), pers = await has('personal'); await ana.shot('3')
    check(3, w.length === 1 && !w[0].off && !w[0].error, `installed in Trabalho: ${w.map((x) => `${x.name} ${x.version}`).join()}`); check(3, pers.length === 0, 'absent from the personal profile')
  })
  await step(4, async () => {
    await p().getByRole('textbox', { name: 'Message' }).last().click(); await p().keyboard.type('ABRIR-1 o site'); await p().keyboard.press('Enter')
    const q = await (async () => { for (let i = 0; i < 4; i++) { const x = await answer('confirm'); if (x) return x } return '' })(); check(4, /127\.0\.0\.1:4811/.test(q), `the app asks the person first: ${q}`)
    check(4, await until(async () => /ABRIU aba [1-9]\d*/.test(await ana.text()), 60000), 'the Bot opened its tab')
    check(4, await until(async () => (await card().locator('img').evaluateAll((x) => x.some((i) => i.naturalWidth > 100))), 20000), 'the conversation shows a live picture of the tab')
    const one = await card().locator('img').getAttribute('src'); saved.bot = await p().evaluate(() => [...document.querySelectorAll('webview')].map((w) => w.partition)).then((all) => all.find((x) => x.startsWith('persist:') && x !== saved.personal && x !== saved.work))
    check(4, !!saved.bot, 'the Bot has a profile of its own'); await card().getByRole('button', { name: t('Open tab'), exact: true }).click(); await wait(2500)
    check(4, (await site('Sem conta', saved.bot)) === 'Sem conta', 'the Bot does not see the accounts of the person'); check(4, !(await onScreen()), 'the page does not take clicks from the person before taking over')
    const dyed = await guest(`document.body.style.background='orange';document.body.style.backgroundColor`, saved.bot); await wait(1500); check(4, dyed === 'orange' && await until(async () => (await card().locator('img').getAttribute('src')) !== one, 20000), 'the picture follows the page'); await ana.shot('4')
  })
  await step(5, async () => {
    await card().getByRole('button', { name: t('Take over'), exact: true }).click(); await until(async () => (await card().locator('img').count()) === 0, 10000)
    check(5, (await card().locator('img').count()) === 0, 'the picture is gone while the person is in control')
    const said = await askBot('OLHAR-2 a conta', /OLHOU[^.]{0,120}/); check(5, said && !/OLHOU (Conta|Sem conta)/.test(said), `the Bot cannot read the page: ${said}`)
    check(5, await enter('conta-do-bot'), 'the person signs in by hand in the Bot tab'); await ana.shot('5')
  })
  await step(6, async () => {
    const before = ((await ana.text()).match(/VOLTOU/g) ?? []).length
    await card().getByRole('button', { name: t('Hand back to the Bot'), exact: true }).click(); const q = await answer('confirm'); if (q) say('question:', q)
    const said = await until(async () => { const m = (await ana.text()).match(/VOLTOU[^.]{0,80}/g) ?? []; return m.length > before && m.at(-1) }, 60000); check(6, /conta-do-bot/.test(said), `the Bot woke up and read the page: ${said}`)
    check(6, await until(async () => (await card().locator('img').count()) > 0, 20000), 'the live picture is back'); await ana.shot('6')
  })
  await step(7, async () => {
    await ana.close(); await ana.open(); say('app open again'); await until(async () => (await p().locator('[data-app-rail]').count()) > 0, 40000); await wait(6000); await openBot(); await openBrowser(); await go(SITE + '/')
    check(7, (await site('conta-pessoal')).includes('conta-pessoal'), 'the personal account is still signed in'); check(7, (await onScreen()) === saved.personal, 'same personal profile')
    await use('Trabalho'); check(7, (await site('conta-trabalho')).includes('conta-trabalho'), 'the work account is still signed in')
    const x = await until(async () => { const y = (await extensions())[saved.work]; return Array.isArray(y) && y.length ? y : 0 }, 20000); check(7, x?.length === 1 && !x[0].off && !x[0].error, 'the extension is still on in Trabalho')
    await use(t('Personal')); check(7, ((await extensions())[saved.personal] ?? []).length === 0, 'and still absent from the personal profile'); await ana.shot('7')
  })
} catch (e) { say('ERR', String(e).slice(0, 500)); await ana.shot('erro') }
clearTimeout(cedo); writeFileSync(path.join(out, 'ia.json'), JSON.stringify({ schema: ia.schema, calls: ia.calls }, null, 1).slice(0, 200000))
say('steps:', [1, 2, 3, 4, 5, 6, 7].map((n) => `${n}=${results.has(n) ? (results.get(n) ? 'pass' : 'FAIL') : 'not run'}`).join(' '))
const ok = [1, 2, 3, 4, 5, 6, 7].every((n) => results.get(n)); if (ok) say('RESULT DONE')
await ana.close().catch(() => {}); process.exit(ok ? 0 : 1)
