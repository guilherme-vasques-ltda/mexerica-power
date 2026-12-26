// Disposable Mac or Windows: installs the final package, checked by its SHA-256, starts the frozen server on this
// same machine with made-up data, signs in a new account and walks the new navigation: Berga in the middle and beside a Bot, pin, drafts, topic tabs, the new tab page and a restart. EXE_LOCAL uses an app already on this machine instead of the package.
// Uses no secret, signs with no certificate and publishes nothing.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, openSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
const manifest = 'bab0410b3807ddb243567550bdbc9a732e0f580c'
execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', manifest])
const PACOTE = JSON.parse(execFileSync('git', ['show', `${manifest}:apps/desktop/scripts/mexerica/prova-motor/pacote.json`], {encoding:'utf8'}))
const SERVER = 'ee0d78830c5960afa49a04788627d851e874838d'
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
const built = path.join(srv, 'apps/desktop')
if (spawnSync('go', ['version']).status !== 0) run('brew', ['install', 'go'])
run('npm', ['install', '--global', 'pnpm@12.11.2'])
run('pnpm', ['install', '--frozen-lockfile'], built)
run('node', ['local-runtime/prepare.mjs', '--targets', 'darwin-arm64', '--openab', '/Applications/Mexerica.app/Contents/Resources/local-runtime/openab', '--require'], built)
run('pnpm', ['exec', 'vite', 'build'], built)
run('pnpm', ['exec', 'electron-builder', '--mac', 'dir', '--arm64', '--publish', 'never', '--config.mac.identity=-', '--config.mac.hardenedRuntime=false', '--config.mac.notarize=false'], built)
exe = path.join(built,'release/mac-arm64/Mexerica.app/Contents/MacOS/Mexerica')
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
const ia = await import(new URL('./ia.mjs', import.meta.url)); await ia.serve(18999); say('local test provider ready')
const ana = await person('ana', 9301); let quem = ana
const p = () => ana.page
const side = () => p().locator('[data-berga-companion]')
const main = () => p().locator('.atlas-composer[contenteditable="true"]:visible:not([data-berga-companion] *)').first()
const berga = () => side().locator('.atlas-composer[contenteditable="true"]:visible').first()
const row = () => p().locator('[data-berga-row] button').first()
const rail = () => p().locator(`nav[aria-label="${t('Conversations with this Bot')}"]`).filter({ visible: true }).last()
const names = () => rail().locator('button:has(bdi)').evaluateAll((x) => x.map((b) => b.querySelector('bdi').textContent + (b.getAttribute('aria-current') ? '*' : '')))
const sideText = async () => (await side().innerText()).replace(/\s+/g, ' ')
// Only the middle column: the list on the left repeats the last message of each Bot.
const mainText = async () => (await main().evaluate((x) => { let e = x; while (e.parentElement && !e.parentElement.querySelector('[data-berga-row],[data-berga-companion]')) e = e.parentElement; return e.innerText })).replace(/\s+/g, ' ')
const send = async (box, words) => { await box.click(); await p().keyboard.type(words); await p().keyboard.press('Enter') }
const openBot = async () => { await p().getByText('Prova', { exact: true }).first().click(); await wait(6000) }
const skip = async () => { const b = p().getByRole('button', { name: 'Pular guia' }); if (await b.count()) { await b.last().click(); await wait(1500) } }
const native = (n) => { if (!win && !linux) spawnSync('screencapture', ['-x', path.join(out, `tela-${n}.png`)]) }
try {
  await ana.open(); say('app open'); await ana.signIn(EMAIL, madeAt)
  await p().evaluate(() => window.api.localRuntimeSetCustomProvider('claude-code', { baseUrl: 'http://127.0.0.1:18999', apiKey: 'chave-ficticia-de-teste-0001', models: ['claude-sonnet-5-6'] }))
  await p().evaluate(() => window.api.localRuntimeAdopt('claude-code').catch(String))
  say('computer online:', String(await until(async () => /"connection":"(online|connected)"/.test(JSON.stringify(await p().evaluate(() => window.api.localRuntimeGetState()))), 60000))); await wait(5000)
    await row().click(); await wait(8000); await skip()
  const os = script => spawnSync('osascript', ['-e', script], {timeout:10000}).status
  const key = async (code,mods='') => {
    const result=os(`tell application "System Events" to key code ${code} ${mods}`)
    if(result!==0) say('key failed',code)
    await wait(1400)
  }
  spawnSync('open',['-a','VoiceOver'])
  await wait(9000)
  await key(48)
  native('welcome')
  await key(36)
  await wait(4500)
  spawnSync('open',['-a','Calculator'])
  await wait(3000)
  await key(124,'using {control down, option down}')
  native('control')
  os('tell application "System Events" to set frontmost of first process whose name is "Mexerica" to true')
  await p().bringToFront()
  await wait(2500)
  native('inicio');await key(48);native('teclado')
  await main().click({position:{x:12,y:10}})
  await wait(2200)
  native('entrada')
  await key(124,'using {control down, option down}')
  native('controle-editor')
  await main().click({position:{x:12,y:10}})
  await key(48)
  native('tab')
  await key(48,'using {shift down}')
  native('volta')
  await main().click({position:{x:12,y:10}})
  await p().keyboard.type('PERGUNTA-1 ao Berga')
  await key(36)
  native('enviado')
  const found=await until(async () => (await mainText()).includes('RESPOSTA-1 da IA'),60000)
  say('answer on screen',found)
  native('resposta')
  await wait(2500)
  native('depois')
  await key(123,'using {control down, option down}')
  native('anterior')
  await key(124,'using {control down, option down}')
  native('proximo')
  const bot = await p().evaluate(team=>window.api.agentCreateBot(team,{title:'Prova',locale:'pt-BR'}),TEAM)
  await p().reload()
  await wait(9000)
  await openBot()
  await row().click()
  await wait(6000)
  await skip()
  await berga().click({position:{x:12,y:10}})
  await wait(2000)
  native('lateral')
  await key(48)
  native('lateral-tab')
  await main().click({position:{x:12,y:10}})
  await wait(2000)
  native('central')
  await rail().locator('button[aria-current]').focus()
  await wait(1700)
  native('principal')
  await key(48)
  native('principal-tab')
  const fold=side().getByRole('button',{name:t('Collapse'),exact:true})
  await fold.click({timeout:4000});await wait(1300);say('collapsed',await side().count()===0);native('collapsed')
} catch(e){say('stage stopped',String(e).slice(0,150));native('fim')}
await ana.close().catch(()=>{})
process.exit(0)
