// Disposable Mac or Windows: installs the final package, checked by its SHA-256, starts the frozen server on this
// same machine with made-up data, signs in a new account and walks MEPO-2536's Drive steps. EXE_LOCAL uses an app already on this machine instead of the package.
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
if (!process.env.EXE_LOCAL) run('npm', ['install', '--global', 'bun@1.4.5'])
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

const ana = await person('ana', 9301); let quem = ana
try {
  await ana.open(); say('app open'); await ana.signIn(EMAIL, madeAt)
  const p = () => ana.page
  // Notices in the corner are dialogs too, and in a small window they cover buttons.
  const NOTICE = /aprovadas automaticamente|Verifique sua conexão/
  const dlg = () => p().getByRole('dialog').filter({ hasNotText: NOTICE }).last()
  const dismiss = async () => { for (let i = 0; i < 4; i++) { const n = p().getByRole('dialog').filter({ hasText: NOTICE }).last(); if (!(await n.count())) return; await n.getByRole('button').filter({ hasNotText: /\S/ }).first().click({ timeout: 5000 }).catch(() => {}); await wait(700) } }
  const row = (name) => p().locator('ul > li').filter({ has: p().getByRole('button', { name: t('Details of {name}', { name }), exact: true }) })
  const has = async (name) => (await row(name).count()) > 0
  const names = () => p().evaluate((d) => [...document.querySelectorAll('ul > li button[aria-label]')].map((b) => b.ariaLabel).filter((l) => l.startsWith(d)).map((l) => l.slice(d.length)), t('Details of {name}', { name: '' }))
  const drive = async () => { await p().locator('[data-app-rail]').getByRole('button', { name: 'Drive', exact: true }).click(); await p().getByRole('button', { name: t('Grid'), exact: true }).waitFor() }
  const pick = async (label, option) => { await p().getByRole('combobox', { name: label }).click(); await p().getByRole('option', { name: option }).first().click(); await wait(1500) }
  const root = async () => { await drive(); await wait(1500) }
  const into = async (name) => { await row(name).getByRole('button').filter({ hasText: name }).first().click(); await until(async () => !(await has(name))) ; await wait(800) }
  const up1 = async () => { await p().getByRole('button', { name: 'Drive', exact: true }).last().click(); await wait(1500) }
  const menu = async (name) => { await row(name).hover(); await p().getByRole('button', { name: t('Actions for {name}', { name }), exact: true }).click(); await p().getByRole('menu').waitFor(); return (await p().getByRole('menuitem').allInnerTexts()).map((x) => x.trim()) }
  const choose = async (label) => { await p().getByRole('menuitem', { name: label, exact: true }).click(); await until(async () => !(await p().getByRole('menu').count()), 3000); await wait(400) }
  const newFolder = async (name) => { await p().getByRole('button', { name: t('New'), exact: true }).last().click(); await choose(t('New folder')); await dlg().getByRole('textbox').fill(name); await dlg().getByRole('button', { name: t('Create'), exact: true }).click(); return until(() => has(name)) }
  const files = (list) => list.map((name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(`conteudo de ${name}`) }))
  const upload = async (...list) => { await p().locator(`input[type=file][aria-label="${t('Upload file')}"]`).setInputFiles(files(list)); return until(async () => { for (const n of list) if (!(await has(n))) return false; return true }, 30000) }
  const tick = async (name) => { await row(name).hover(); await row(name).getByRole('checkbox').click() }
  const selected = async () => (await p().getByRole('checkbox', { checked: true }).count())
  /** Files from outside: the browser events of a drop, with real File objects. */
  const dropFiles = (where, list, only) => where.evaluate((el, { list, only }) => { const d = new DataTransfer(); for (const n of list) d.items.add(new File([`conteudo de ${n}`], n, { type: 'text/plain' })); const send = (k) => el.dispatchEvent(new DragEvent(k, { bubbles: true, cancelable: true, dataTransfer: d })); send('dragenter'); send('dragover'); if (!only) send('drop') }, { list, only })

  if (process.env.PASSO_11) {
    // The published version against the new server: it does not know the locks, so the server has to refuse.
    await p().locator('[data-app-rail]').getByRole('button', { name: 'Drive', exact: true }).click(); await wait(5000); await ana.shot('11-antes')
    const all = () => p().evaluate((x) => [...document.querySelectorAll('button[aria-label]')].map((b) => b.ariaLabel).filter((l) => l.startsWith(x)).map((l) => l.slice(x.length)), t('Actions for {name}', { name: '' }))
    const old = await all(), alvo = old[0]; say('folders in the old app:', old.join(', '))
    await p().getByRole('button', { name: t('Actions for {name}', { name: alvo }), exact: true }).click(); const itens = (await p().getByRole('menuitem').allInnerTexts()).map((x) => x.trim()); say('menu:', itens.join(', '))
    await choose(t('Rename')); const d = dlg(); await d.getByRole('textbox').fill('Trocada'); await d.getByRole('button', { name: t('Save'), exact: true }).click(); await wait(5000); await ana.shot('11-recusa')
    const aviso = (await d.getByRole('alert').allInnerTexts()).join(' '); check(11, aviso.length > 0, `notice: ${aviso}`)
    await p().keyboard.press('Escape'); await wait(1500); const now = await all(); check(11, now.includes(alvo) && !now.includes('Trocada'), `the folder kept its name: ${now.join(', ')}`)
    throw new Error('PASSO_11 ends here')
  }
  await drive(); await wait(3000); await ana.shot('1-drive')
  const mode = async (k) => (await p().getByRole('button', { name: t(k), exact: true }).getAttribute('aria-pressed')) === 'true'
  await p().getByRole('button', { name: t('List'), exact: true }).click(); check(1, await until(() => mode('List')), 'list view chosen')
  await ana.close(); await ana.open(); await until(async () => (await p().locator('[data-app-rail]').count()) > 0, 40000); await drive()
  check(1, await until(() => mode('List')), 'still in list view after the app was closed and opened'); await p().getByRole('button', { name: t('Grid'), exact: true }).click(); await wait(1500)

  await until(async () => (await names()).length > 0)
  const start = await names(), locked = []
  for (const n of start) if (await row(n).getByRole('img', { name: t('Locked folder') }).count()) locked.push(n)
  check(2, start.length > 0 && locked.length === start.length, `starting folders with a lock: ${locked.join(', ')}`)
  const lockedMenu = await menu(locked[0]); await p().keyboard.press('Escape'); await wait(500)
  const three = [t('Rename'), t('Move'), t('Delete')]
  check(2, !three.some((x) => lockedMenu.includes(x)), `menu of a locked folder: ${lockedMenu.join(', ')}`)
  check(2, await newFolder('Minha pasta'), 'own folder made'); check(2, !(await row('Minha pasta').getByRole('img', { name: t('Locked folder') }).count()), 'own folder has no lock')
  const ownMenu = await menu('Minha pasta'); await p().keyboard.press('Escape'); await wait(500)
  check(2, three.every((x) => ownMenu.includes(x)), `menu of an own folder: ${ownMenu.join(', ')}`); await ana.shot('2-cadeados')

  await dropFiles(row('Minha pasta'), ['a.txt', 'b.txt'], true); await wait(300)
  check(3, (await row('Minha pasta').getAttribute('data-drop-target')) !== null, 'the folder is highlighted'); await ana.shot('3-destaque')
  await dropFiles(row('Minha pasta'), ['a.txt', 'b.txt']); await wait(4000); await into('Minha pasta')
  check(3, await until(async () => (await has('a.txt')) && (await has('b.txt'))), 'both files are in the folder')

  const before = (await names()).length
  await dismiss(); await p().getByRole('button', { name: t('New'), exact: true }).last().click(); await choose(t('New document')); await dlg().waitFor()
  await dropFiles(dlg(), ['nao-envie.txt']); await wait(4000); await ana.shot('4-janela')
  await p().keyboard.press('Escape'); await until(async () => !(await dlg().count())); await wait(1000)
  check(4, (await names()).length === before && !(await has('nao-envie.txt')), 'a file dropped on the open window is not sent')

  check(5, await upload('c.txt', 'd.txt'), 'two more files'); check(5, await newFolder('Destino'), 'destination made')
  await tick('a.txt'); await row('b.txt').getByRole('button').filter({ hasText: 'b.txt' }).first().click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] })
  check(5, (await selected()) === 2, `box and modifier click: ${await selected()} selected`)
  // A range replaces what was selected, from the last item picked to this one.
  await p().getByRole('button', { name: t('Clear selection'), exact: true }).click(); await tick('a.txt')
  await row('c.txt').getByRole('button').filter({ hasText: 'c.txt' }).first().click({ modifiers: ['Shift'] }); check(5, (await selected()) === 3, `shift click: ${await selected()} selected`); await ana.shot('5-tres')
  await row('b.txt').getByRole('button').filter({ hasText: 'b.txt' }).first().dragTo(row('Destino'))
  check(5, await until(async () => !(await has('a.txt')) && !(await has('b.txt')) && !(await has('c.txt'))), 'the three left the open folder'); await into('Destino')
  check(5, await until(async () => (await has('a.txt')) && (await has('b.txt')) && (await has('c.txt'))), 'the three are in the destination')

  await tick('a.txt'); await tick('b.txt'); await menu('a.txt'); await choose(t('Rename')); await dlg().waitFor(); await p().keyboard.press('Escape')
  check(6, await until(async () => !(await dlg().count()), 5000), 'Escape closed the window'); check(6, (await selected()) === 2, `${await selected()} still selected`)

  await tick('c.txt'); check(7, (await selected()) === 3, 'three selected')
  const move = async () => { await p().getByRole('button', { name: t('Move'), exact: true }).click(); const d = dlg(); await d.waitFor(); return d }
  await newFolderIn()
  async function newFolderIn() { await p().getByRole('button', { name: t('Clear selection'), exact: true }).click(); await newFolder('Final'); for (const n of ['a.txt', 'b.txt', 'c.txt']) await tick(n) }
  const walk = async (d) => { for (const n of ['Minha pasta', 'Destino', 'Final']) { await d.locator('ul > li').getByRole('button').filter({ hasText: n }).first().click(); await wait(1200) } return d.getByRole('button', { name: t('Move here'), exact: true }) }
  await dismiss(); const go = await walk(await move()); servidor.kill('SIGKILL'); await wait(1500); await go.click()
  const avisos = async () => (await p().locator('[role=alert], [data-sonner-toast], [data-toast], [role=status]').allInnerTexts()).join(' | ').replace(/\s+/g, ' ')
  check(7, await until(async () => !(await avisos()).includes(t('Moving…')) && (await avisos()).includes('a.txt, b.txt, c.txt'), 90000), `without the server the app says so: ${(await avisos()).slice(0, 300)}`)
  await wait(3000); await ana.shot('7-sem-rede'); say(`SEE step 7: without the server, ${await selected()} selected and ${(await names()).length} items on screen`)
  say('server back:', (await ligar()) || 'NOT READY'); await wait(3000)
  if (!(await has('a.txt'))) { await p().getByRole('button', { name: t('Refresh'), exact: true }).click(); await until(() => has('a.txt')) }
  await wait(1500); await ana.shot('7-de-volta'); check(7, (await selected()) === 3, `with the server back, ${await selected()} still selected`)
  for (const n of ['a.txt', 'b.txt', 'c.txt']) if (!(await row(n).getByRole('checkbox', { checked: true }).count())) await tick(n)
  await dismiss(); await (await walk(await move())).click(); check(7, await until(async () => !(await has('a.txt')) && !(await has('c.txt')), 40000), 'moved after the server came back')
  await into('Final'); check(7, await until(async () => (await has('a.txt')) && (await has('b.txt')) && (await has('c.txt'))), 'the three are in the new folder')

  await menu('a.txt'); await choose(t('Move to the trash')); await dlg().or(p().getByRole('alertdialog')).last().getByRole('button', { name: t('Move to the trash'), exact: true }).click()
  check(8, await until(async () => !(await has('a.txt'))), 'the file left the folder')
  await pick(t('Status'), t('Trash')); check(8, await until(() => has('a.txt')), 'it is in the trash'); await ana.shot('8-lixeira'); await row('a.txt').getByRole('button', { name: t('Restore'), exact: true }).click(); await until(async () => !(await has('a.txt')))
  await pick(t('Status'), t('Active')); for (const n of ['Minha pasta', 'Destino', 'Final']) await into(n)
  check(8, await until(() => has('a.txt')), 'restored to the same folder')

  const link = async (name) => { await p().evaluate(() => navigator.clipboard.writeText('')).catch(() => {}); await menu(name); await choose(t('Copy link')); return until(() => p().evaluate(() => navigator.clipboard.readText())) }
  await p().context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
  const pessoal = await link('a.txt'); await pick(t('Location'), t('Team')); await upload('da-equipe.txt'); const daEquipe = await link('da-equipe.txt')
  const limpo = (x) => String(x).replace(TEAM, 'TEAM').replace(USERID, 'USER').slice(0, 200); say('links:', limpo(pessoal), limpo(daEquipe)); await ana.shot('9-equipe')
  await ana.close()

  const mb = admin('bootstrap', '--email', 'bia@example.org', '--team', 'Outra'), biaAt = Date.now(), BIA = /^User \S+ \(([^)]*)\)/m.exec(mb)[1]
  const bia = await person('bia', 9302); quem = bia; await bia.open(); await bia.signIn('bia@example.org', biaAt)
  const follow = async (web) => { const url = `mexerica://open?url=${encodeURIComponent(web)}`; if (process.platform === 'darwin') spawnSync('open', ['-a', '/Applications/Mexerica.app', url]); else spawnSync(exe, [...bia.flags, url], { env: bia.env, timeout: 15000 }); await wait(7000); return bia.text() }
  const fora = await follow(daEquipe); await bia.shot('9-fora'); check(9, !fora.includes('da-equipe.txt'), `outside the team the file is not shown: ${fora.slice(-160)}`)
  read(BUN, ['-e', `const { MongoClient, ObjectId } = await import('mongodb'); const c = await new MongoClient('${MONGO}').connect(); await c.db('nuphos').collection('teams').updateOne({ _id: new ObjectId('${TEAM}') }, { $push: { members: { userId: new ObjectId('${BIA}'), role: 'EDITOR', joinedAt: new Date() } } }); await c.close()`], backend)
  await bia.page.reload(); await wait(8000)
  const dentro = await follow(daEquipe); await bia.shot('9-membro'); check(9, dentro.includes('da-equipe.txt'), `a member sees the file: ${dentro.slice(-200)}`)
  check(9, (await bia.page.getByRole('button', { name: new RegExp(t('Download')) }).count()) > 0, 'with a button to download')
  const outro = await follow(pessoal); await bia.shot('10-pessoal'); check(10, outro.includes(t('Not available')) && !outro.includes('a.txt'), `a personal link opened by someone else: ${outro.slice(-160)}`)
  await bia.close()
} catch (e) { say('ERR', String(e?.stack ?? e).slice(0, 900)); await quem.shot('erro'); say((await quem.text().catch(() => '')).slice(0, 500)) }
clearTimeout(cedo); await quem.close().catch(() => {})
const all = process.env.PASSO_11 ? [11] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
say('steps:', all.map((n) => `${n}=${results.has(n) ? (results.get(n) ? 'pass' : 'FAIL') : 'not run'}`).join(' '))
const good = all.every((n) => results.get(n)); if (good) say('RESULT DONE')
servidor.kill('SIGKILL'); process.exit(good ? 0 : 1)
