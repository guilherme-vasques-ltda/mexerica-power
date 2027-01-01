// Rehearsal, never merged: installs the published Desktop from zero, connects an AI and checks it
// comes online without the app being reopened. Test server and invented accounts only.
//   node prova.mjs --saida <folder> [--rodadas ignored]
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus, homedir, tmpdir, totalmem } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1] }
const OUT = resolve(arg('saida', 'saida')); const W = resolve(arg('pasta', join(homedir(), 'prova-video')))
const BRANCH = 'main', FIX = 'fix/first-install-connects', APP = '0.186.1', REPO = 'https://github.com/guilherme-vasques-ltda/mexerica-power'
const win = process.platform === 'win32', mac = process.platform === 'darwin'
const FIM = Date.now() + Number(arg('minutos', 33)) * 60_000, T0 = Date.now()
mkdirSync(OUT, { recursive: true }); mkdirSync(W, { recursive: true })
const pausa = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (...a) => { const l = `[${String(Math.round((Date.now() - T0) / 1000)).padStart(4)}s] ${a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')}`; console.log(l); appendFileSync(join(OUT, 'passos.log'), l + '\n') }
const res = { sistema: process.platform, cpu: cpus()[0].model, nucleos: cpus().length, memoriaGB: Math.round(totalmem() / 2 ** 30), pedidos: [] }
const grava = () => writeFileSync(join(OUT, 'resultado.json'), JSON.stringify(res, null, 1))
const sh = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', shell: win && /^(npm|opencode)$/.test(cmd), maxBuffer: 1 << 28, ...o }); if (r.status !== 0 && !o.ok) throw new Error(`${cmd} ${args.join(' ').slice(0, 200)}: ${r.error ?? ''} ${(r.stderr || r.stdout || '').slice(-600)}`); return (r.stdout ?? '') + (r.stderr ?? '') }
const run = (cmd, args, o = {}) => new Promise((ok, no) => { const c = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], shell: win && /^(npm|opencode)$/.test(cmd), ...o }); let e = ''; c.stderr.on('data', (d) => { e = (e + d).slice(-600) }); c.on('error', no); c.on('exit', (s) => s === 0 ? ok() : no(new Error(`${cmd} ${args.join(' ').slice(0, 160)}: ${s} ${e}`))) })
const baixa = (url, f) => existsSync(f) ? Promise.resolve() : run('curl', ['-sSfL', '--retry', '3', '-A', 'mexerica-video-test/1.0 (' + REPO + ')', '-o', f, url])
const acha = (dir, re, n = 5) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const f = join(dir, e.name); if (re.test(f) && !e.isDirectory()) return f; if (e.isDirectory() && n && !e.name.endsWith('.app')) { const x = acha(f, re, n - 1); if (x) return x } } }
const abre = async (url, nome, re) => { const d = join(W, nome); if (!existsSync(d)) { const f = join(W, url.split('/').pop()); await baixa(url, f); mkdirSync(d); await run(f.endsWith('.zip') && !win && !mac ? 'unzip' : win ? 'C:\\Windows\\System32\\tar.exe' : 'tar', f.endsWith('.zip') && !win && !mac ? ['-qo', f, '-d', d] : ['-xf', f, '-C', d]) } const x = acha(d, re); if (!x) throw new Error('missing in ' + nome); if (!win) chmodSync(x, 0o755); return x }
const alvo = win ? 'windows-x64' : mac ? 'darwin-aarch64' : 'linux-x64'

async function servidor() {
  const bun = process.env.BUN ?? await abre(`https://github.com/oven-sh/bun/releases/download/bun-v1.4.5/bun-${alvo}.zip`, 'bun', win ? /bun\.exe$/ : /\/bun$/)
  process.env.PATH = dirname(bun) + delimiter + process.env.PATH
  const mp = join(W, 'mp')
  if (!existsSync(mp)) await run('git', ['clone', '-q', '--depth', '1', '-b', BRANCH, REPO + '.git', mp])
  res.codigo = sh('git', ['rev-parse', 'HEAD'], { cwd: mp }).trim(); say('codigo', res.codigo)
  await run(bun, ['install', '--frozen-lockfile', '--ignore-scripts'], { cwd: mp }); await run(bun, ['install', '--frozen-lockfile'], { cwd: join(mp, 'apps/backend') })
  const env = { ...process.env, E2E_ARTIFACTS: join(W, 'art-' + Date.now()) }
  if (win || mac) {
    const pronto = win && ['8.0', '7.0'].map((v) => `C:\\Program Files\\MongoDB\\Server\\${v}\\bin\\mongod.exe`).find(existsSync)
    env.MONGOD = pronto || await abre(win ? 'https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-8.0.4.zip' : 'https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.4.tgz', 'mongo', win ? /mongod\.exe$/ : /bin\/mongod$/)
    env.RUSTFS = await abre(`https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-${win ? 'windows-x86_64' : 'macos-aarch64'}-v1.0.0.zip`, 'rustfs', win ? /rustfs[^\\]*\.exe$/ : /\/rustfs$/)
  } else sh('sed', ['-i', "s/\\['docker', 'run', '--rm', '-e'/['docker', 'run', '--rm', '--ulimit', 'nofile=64000:64000', '-e'/", join(mp, 'scripts/e2e/stack.ts')])
  mkdirSync(env.E2E_ARTIFACTS); const log = join(W, 'servidor.log'); writeFileSync(log, ''); const fd = openSync(log, 'a')
  const c = spawn(process.execPath, ['scripts/e2e/wikis-servidor.ts'], { cwd: mp, env, stdio: ['ignore', fd, fd], detached: !win })
  for (let i = 0; i < 150; i++) { if (readFileSync(log, 'utf8').includes('SERVIDOR PRONTO')) return c; if (c.exitCode !== null) break; await pausa(1000) }
  const b = join(env.E2E_ARTIFACTS, 'backend.log'); throw new Error('server: ' + readFileSync(log, 'utf8').slice(-1500) + (existsSync(b) ? readFileSync(b, 'utf8').slice(-1500) : ''))
}

/** The app of this branch, built here: the published one has neither the Stop nor the Node this needs. */
async function monta() {
  const d = join(W, 'mpd', 'apps', 'desktop'), t0 = Date.now(), base = `${REPO}/releases/download/desktop-v${APP}/`
  await run('git', ['clone', '-q', '--depth', '1', '-b', FIX, REPO + '.git', join(W, 'mpd')])
  let openab
  if (win) { const f = join(W, 'app.exe'); await baixa(`${base}Mexerica-${APP}-x64.exe`, f); sh(f, ['/S']); openab = join(process.env.LOCALAPPDATA, 'Programs', 'Mexerica', 'resources', 'local-runtime', 'openab.exe') }
  else { const f = join(W, 'app.zip'); await baixa(`${base}Mexerica-${APP}-arm64.zip`, f); mkdirSync(join(W, 'pub')); sh('ditto', ['-xk', f, join(W, 'pub')]); openab = join(W, 'pub', 'Mexerica.app/Contents/Resources/local-runtime/openab') }
  const y = (cmd, args) => new Promise((ok, no) => {
    const c = spawn(cmd, args, { cwd: d, shell: win, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } }); let o = ''
    for (const f of [c.stdout, c.stderr]) f.on('data', (x) => { o = (o + x).slice(-9000) })
    c.on('error', no); c.on('exit', (n) => { appendFileSync(join(OUT, 'montagem.log'), `\n$ ${cmd} ${args.join(' ')}\n${o}`); n === 0 ? ok() : no(new Error(`build: ${cmd} ${args.join(' ')}: ${o.slice(-1500)}`)) })
  })
  await y('npm', ['i', '-g', 'pnpm@10']); await y('pnpm', ['install', '--frozen-lockfile']); say('dependencias do app', Math.round((Date.now() - t0) / 1000))
  const alvoApp = win ? 'win32-x64' : 'darwin-arm64'
  await y('node', ['local-runtime/prepare.mjs', '--targets', alvoApp, '--openab', win ? `"${openab}"` : openab]); say('motor do app', Math.round((Date.now() - t0) / 1000))
  await y('pnpm', ['exec', 'vite', 'build']); say('telas do app', Math.round((Date.now() - t0) / 1000))
  await y('pnpm', ['exec', 'electron-builder', ...(win ? ['--win', 'dir', '--x64'] : ['--mac', 'dir', '--arm64', '--config.mac.notarize=false', '--config.mac.identity=null']), '--publish', 'never'])
  EXE = win ? join(d, 'release', 'win-unpacked', 'Mexerica.exe') : join(d, 'release', 'mac-arm64', 'Mexerica.app', 'Contents', 'MacOS', 'Mexerica')
  if (mac) sh('codesign', ['--force', '--deep', '-s', '-', join(d, 'release', 'mac-arm64', 'Mexerica.app')])
  if (!existsSync(EXE)) throw new Error('no app: ' + readdirSync(join(d, 'release')).join(' ')); res.montouEm = Math.round((Date.now() - t0) / 1000); say('app montado', res.montouEm)
}
let EXE
let perfil
async function aplicativo() {
  const base = `${REPO}/releases/download/desktop-v${APP}/`
  const exe = EXE
  const T = perfil ??= mkdtempSync(join(realpathSync.native(tmpdir()), 'mexerica-smoke-')), casa = join(T, 'home')
  for (const d of ['home', 'app-data/Mexerica', 'session-data']) mkdirSync(join(T, d), { recursive: true })
  const env = { ...process.env, ...(mac ? {} : { HOME: casa }), NUPHOS_E2E: '1', NUPHOS_CLI_CONFIG: join(T, 'cli.yaml'), MEXERICA_SMOKE_HOME: T, MEXERICA_API_URL: 'http://127.0.0.1:19500', ...(win ? { USERPROFILE: casa, APPDATA: join(casa, 'AppData', 'Roaming'), LOCALAPPDATA: join(casa, 'AppData', 'Local') } : {}) }
  const fd = openSync(join(OUT, `app-${rodada}.log`), 'a')
  const c = spawn(exe, ['--remote-debugging-port=31950', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling', ...(mac ? ['--use-mock-keychain'] : win ? [] : ['--no-sandbox'])], { env, stdio: ['ignore', fd, fd], detached: !win })
  const { chromium } = createRequire(join(W, 'pw', 'x.js'))('playwright-core')
  for (let i = 0; i < 90; i++) { await pausa(1000); const b = await chromium.connectOverCDP('http://127.0.0.1:31950').catch(() => null); const p = b?.contexts().flatMap((x) => x.pages()).find((x) => !x.url().startsWith('devtools')); if (p) { p.setDefaultTimeout(40_000); return { p, c } } }
  throw new Error('the app did not open')
}

let p, ap, rodada = 0
const ask = async (a) => { const r = await fetch('http://127.0.0.1:19500/__prova/' + a); if (!r.ok) throw new Error(await r.text()); return r.json() }
const mata = (c) => { if (win) spawnSync('taskkill', ['/T', '/F', '/PID', String(c.pid)]); else try { process.kill(-c.pid, 'SIGKILL') } catch {} }

async function instalaDoZero() {
  perfil = undefined; ap = await aplicativo(); p = ap.p
  const { a: email } = await ask('empresa')
  await p.locator('input[type=email]').waitFor({ timeout: 90_000 }); await p.evaluate(() => { localStorage.setItem('nuphos.locale', 'pt-BR'); location.reload() }); await pausa(6000)
  await p.locator('input[type=email]').fill(email); await p.keyboard.press('Enter'); const f = p.locator('input[placeholder="000000"]'); await f.waitFor()
  let c; for (let i = 0; i < 60 && !c; i++) { c = (await ask('codigo?email=' + encodeURIComponent(email))).code; await pausa(500) }
  await f.fill(c); await p.getByRole('checkbox').first().waitFor(); for (const d of await p.getByRole('checkbox').all()) await d.check()
  say('clique em Aceitar', new Date().toISOString())
  await p.getByRole('button', { name: 'Aceitar e continuar' }).click(); await p.getByRole('button', { name: 'Drive', exact: true }).first().waitFor({ timeout: 90_000 })
  const st = await p.evaluate(() => window.api.localRuntimeAdopt('opencode')); say('entrou, opencode', st.agents.opencode)
  for (let i = 0; i < 45; i++) { const x = await p.evaluate(() => window.api.localRuntimeGetState()).catch(() => null); if (x?.agents.opencode.online) return true; await pausa(2000) }
  return false
}

try {
  await run('npm', ['i', '--prefix', join(W, 'pw'), 'playwright-core'], { cwd: W })
  if (!sh('opencode', ['--version'], { ok: true }).match(/\d+\.\d+/)) await run('npm', ['i', '-g', 'opencode-ai@1.19.6'])
  await monta(); const s = await servidor(); say('servidor pronto')
  res.rodadas = []
  for (rodada = 1; rodada <= (mac ? 3 : 1); rodada++) {
    const ok = await instalaDoZero().catch((e) => { say('erro', String(e).slice(0, 400)); return false })
    res.rodadas.push(ok); say('rodada', rodada, ok ? 'IA conectou sem reabrir' : 'IA NAO conectou', new Date().toISOString()); grava()
    mata(ap.c); if (mac) spawnSync('pkill', ['-9', '-f', 'Mexerica.app']); await pausa(10_000)
  }
  const art = readdirSync(W).find((d) => d.startsWith('art-')); const log = art && join(W, art, 'backend.log')
  if (log) writeFileSync(join(OUT, 'servidor-conexao.log'), readFileSync(log, 'utf8').split('\n').filter((l) => /legal-consent|\/agent\/devices|runtime-tunnel|local_runtime/.test(l)).join('\n'))
  mata(s)
  if (res.rodadas.includes(false)) process.exitCode = 1
} catch (e) { say('falhou', String(e.stack ?? e).slice(0, 1500)); process.exitCode = 1 }
process.exit()
