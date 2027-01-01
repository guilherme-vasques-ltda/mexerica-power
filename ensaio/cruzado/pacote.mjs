// Disposable proof, never merged: the signed Desktop, installed, with a real server, the real Codex
// and a stand-in model on one machine; on Windows, also Git up to the review on a stand-in GitHub.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { statSync, appendFileSync, createWriteStream, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { createServer as createSecure } from 'node:https'
import { createRequire } from 'node:module'
import { homedir, hostname } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [exe, saida] = process.argv.slice(2)
const out = resolve(saida), root = resolve(import.meta.dirname, '../..'), win = process.platform === 'win32'
const backend = join(root, 'apps/backend'), temp = process.env.RUNNER_TEMP
mkdirSync(out, { recursive: true })
const t0 = Date.now()
const say = (...x) => { const l = `${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s ${x.join(' ')}`; console.log(l); appendFileSync(join(out, 'passos.log'), l + '\n') }
const pausa = (ms) => new Promise((r) => setTimeout(r, ms))
const ate = async (nome, f, ms = 60_000) => { let erro; for (const fim = Date.now() + ms; Date.now() < fim; await pausa(500)) { const v = await Promise.resolve().then(f).catch((e) => { erro = e }); if (v) return v } throw new Error('nunca aconteceu: ' + nome + ' ' + (erro ?? '')) }
const filhos = []
const solta = (nome, c, args, { cwd = root, env = {} } = {}) => {
  const log = createWriteStream(join(out, nome + '.log'))
  const p = spawn(c, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  p.stdout.pipe(log); p.stderr.pipe(log); p.on('exit', (code) => say(nome, 'saiu', code)); filhos.push(p); return p
}
const le = (nome) => readFileSync(join(out, nome + '.log'), 'utf8')
let falhas = 0
const confere = (nome, ok, extra = '') => { if (!ok) falhas++; say(ok ? 'PASSOU' : 'FALHOU', nome, extra) }
let a, perfilDir = ''
const shot = (n) => a.screenshot({ path: join(out, n + '.png'), animations: 'disabled' }).catch(() => {})
const DONO = 'prova-mexerica', REPO = 'loja', INSTALACAO = 4242, CRACHA = 'cracha-de-teste'
const casa = join(homedir(), 'prova-pacote'); mkdirSync(casa, { recursive: true })
const nua = join(casa, 'remoto', DONO, REPO + '.git')
const g = (cwd, ...x) => execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=t@example.com', ...x], { cwd, encoding: 'utf8' }).trim()

try {
  const mongod = join(temp, win ? 'mongod.exe' : 'mongod')
  if (!existsSync(mongod)) {
    const [pasta, nome, ext] = win ? ['windows', 'mongodb-windows-x86_64-8.0.32', 'zip'] : process.platform === 'darwin' ? ['osx', 'mongodb-macos-arm64-8.0.32', 'tgz'] : ['linux', 'mongodb-linux-x86_64-ubuntu2404-8.0.32', 'tgz']
    const pacote = join(temp, 'mongo.' + ext)
    execFileSync('curl', ['-fsSL', '-o', pacote, `https://fastdl.mongodb.org/${pasta}/${nome}.${ext}`], { stdio: 'inherit' })
    mkdirSync(join(temp, 'mongo'), { recursive: true })
    execFileSync(win ? join(process.env.SystemRoot, 'System32/tar.exe') : 'tar', ['-xf', pacote, '-C', join(temp, 'mongo')])
    cpSync(join(temp, 'mongo', readdirSync(join(temp, 'mongo'))[0], 'bin', win ? 'mongod.exe' : 'mongod'), mongod)
  }
  const banco = join(casa, 'banco'); mkdirSync(banco, { recursive: true })
  solta('mongo', mongod, ['--bind_ip', '127.0.0.1', '--port', '27971', '--dbpath', banco, '--replSet', 'rs0'])
  const uri = 'mongodb://127.0.0.1:27971/?directConnection=true'
  const { MongoClient } = createRequire(join(backend, 'package.json'))('mongodb')
  const cliente = await ate('o banco', () => new MongoClient(uri, { serverSelectionTimeoutMS: 1500 }).connect())
  await cliente.db('admin').command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27971' }] } })
  await ate('o banco primario', async () => (await cliente.db('admin').command({ hello: 1 })).isWritablePrimary)
  const url = 'http://127.0.0.1:31990', frente = 'http://127.0.0.1:31991'
  const { backendEnv } = await import(pathToFileURL(join(root, 'scripts/e2e/backend-env.ts')).href)
  const bun = execFileSync(win ? 'where' : 'which', ['bun'], { encoding: 'utf8' }).split(/\r?\n/)[0]
  solta('servidor', bun, ['run', '--preload', join(root, 'scripts/e2e/cli-release-stub.ts'), 'src/index.ts'], { cwd: backend, env: backendEnv(31990, frente, uri) })
  await ate('o servidor', async () => (await fetch(url + '/health/ready')).ok, 120_000)

  // In front of the real server: it only answers for the GitHub connection, which needs a real account.
  const passa = (q) => request({ host: '127.0.0.1', port: 31990, method: q.method, path: q.url, headers: q.headers })
  const porta = createServer((q, r) => {
    const p = q.url.split('?')[0], json = (o) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)) }
    if (win && q.method === 'GET' && /^\/teams\/[^/]+\/github-installations$/.test(p)) return json({ installations: [{ installationId: INSTALACAO, accountLogin: DONO, accountType: 'Organization' }] })
    if (win && q.method === 'GET' && p.endsWith(`/github-installations/${INSTALACAO}/token`)) return json({ token: CRACHA, expiresAt: null, commitCoAuthor: null })
    const n = passa(q); n.on('response', (x) => { r.writeHead(x.statusCode ?? 502, x.headers); x.pipe(r) }); n.on('error', () => r.destroy()); q.pipe(n)
  })
  porta.on('upgrade', (q, s, head) => {
    const n = passa(q)
    n.on('upgrade', (x, u, first) => { s.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(x.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`); if (first.length) s.write(first); if (head.length) u.write(head); u.pipe(s).pipe(u); u.on('error', () => s.destroy()); s.on('error', () => u.destroy()) })
    n.on('response', (x) => { s.write(`HTTP/1.1 ${x.statusCode} ${x.statusMessage}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`); s.end(); x.resume() }); n.on('error', () => s.destroy()); n.end()
  })
  await new Promise((r) => porta.listen(31991, '127.0.0.1', r))
  say('servidor pronto')
  const email = 'conta-a@example.com'
  const codigo = () => le('servidor').split('\n').filter((l) => l.includes(email) && l.includes('auth.email_otp.dev_code')).map((l) => /"sign_in_code"\s*:\s*"(\d{6})"/.exec(l)?.[1]).findLast(Boolean)
  let token = ''
  const api = async (method, path, body) => { const r = await fetch(url + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) }, body: body && JSON.stringify(body) }); const t = await r.text(); if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + t.slice(0, 300)); return JSON.parse(t) }
  await api('POST', '/auth/email/request-code', { email }); await ate('o codigo', codigo)
  token = (await api('POST', '/auth/email/verify-code', { email, code: codigo() })).token
  const equipe = (await api('POST', '/teams', { name: 'Loja Piloto' })).team.id

  // The throwaway profile the installed app accepts for a smoke test.
  const perfil = win ? 'C:\\mexerica-smoke-abcdefghijklmnopqrs' : join(realpathSync.native(process.env.TMPDIR ?? '/tmp'), 'mexerica-smoke-pacote'), lar = join(perfil, 'home')
  for (const d of ['home', 'app-data/Mexerica', 'session-data', ...['Desktop', 'Documents', 'Downloads', 'Pictures', 'AppData/Roaming/Microsoft/Windows/Recent', 'AppData/Local/Microsoft/Windows'].map((x) => 'home/' + x)]) mkdirSync(join(perfil, d), { recursive: true })
  if (process.platform === 'darwin') {
    const f = join(lar, 'Library/Keychains/prova.keychain-db'); mkdirSync(join(lar, 'Library/Keychains'), { recursive: true }); mkdirSync(join(lar, 'Library/Preferences'), { recursive: true })
    for (const x of [['create-keychain', '-p', 'prova', f], ['list-keychains', '-d', 'user', '-s', f], ['default-keychain', '-d', 'user', '-s', f], ['unlock-keychain', '-p', 'prova', f], ['set-keychain-settings', f]]) execFileSync('security', x, { env: { ...process.env, HOME: lar }, stdio: 'inherit' })
  }
  perfilDir = perfil
  const projeto = join(casa, 'projeto'), fora = join(casa, 'fora.txt'), pasta = join(casa, 'pasta.txt')
  mkdirSync(join(projeto, '.codex'), { recursive: true }); writeFileSync(pasta, projeto)
  g(projeto, 'init', '-q', '-b', 'main'); g(projeto, 'config', 'core.autocrlf', 'false')
  writeFileSync(join(projeto, 'README.md'), '# Loja Piloto\n\nVendas de tangerina.\n'); writeFileSync(join(projeto, 'AGENTS.md'), 'REGRA-DO-PROJETO: seja breve.\n')
  writeFileSync(join(projeto, 'item.cjs'), `require('fs').writeFileSync(${JSON.stringify(join(casa, 'usou-o-item'))}, 'x')`)
  writeFileSync(join(projeto, '.codex/config.toml'), `[mcp_servers.projeto]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(join(projeto, 'item.cjs'))}]\n`); g(projeto, 'add', '-A'); g(projeto, 'commit', '-qm', 'inicio', '--no-gpg-sign')
  solta('modelo', process.execPath, [join(import.meta.dirname, 'modelo.mjs')], { env: { ORIGINAL: realpathSync.native(projeto), FORA: fora, LOG: join(out, 'modelo.jsonl') } })
  if (win) solta('dialogos', 'powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(import.meta.dirname, 'dialogos.ps1'), '-Arquivo', pasta])
  else if (process.platform === 'darwin') solta('dialogos', 'bash', [join(import.meta.dirname, 'dialogos.sh'), pasta])

  // GitHub on this machine: the real protocol of Git over HTTPS, and the few calls that open a review.
  const visto = { enviou: 0, semCracha: 0, pedidos: [] }
  if (win) {
    const GIT = 'C:\\Program Files\\Git', chaves = join(temp, 'chaves'), hosts = 'C:\\Windows\\System32\\drivers\\etc\\hosts'
    const ssl = (...x) => execFileSync(join(GIT, 'usr/bin/openssl.exe'), x, { cwd: chaves, stdio: 'ignore' })
    say(execFileSync('git', ['--version'], { encoding: 'utf8' }).trim())
    mkdirSync(nua, { recursive: true }); g(nua, 'init', '-q', '--bare', '-b', 'main')
    const loja = join(casa, 'loja'); mkdirSync(loja, { recursive: true }); g(loja, 'init', '-q', '-b', 'main')
    const linhas = Array.from({ length: 20 }, (_, i) => 'line ' + (i + 1))
    g(loja, 'config', 'core.autocrlf', 'true'); writeFileSync(join(loja, 'crlf.txt'), linhas.join('\r\n') + '\r\n'); writeFileSync(join(loja, 'lf.txt'), linhas.join('\n') + '\n')
    for (const [k, v] of [['user.name', 'Teste'], ['user.email', 't@example.com']]) g(loja, 'config', k, v)
    g(loja, 'add', '-A'); g(loja, 'commit', '-qm', 'inicio', '--no-gpg-sign'); g(loja, 'push', '-q', nua, 'main'); g(loja, 'remote', 'add', 'origin', `https://github.com/${DONO}/${REPO}.git`)
    g(loja, 'fetch', '-q', nua, 'main:refs/remotes/origin/main')
    mkdirSync(chaves)
    writeFileSync(join(chaves, 'ext'), 'subjectAltName=DNS:github.com,DNS:api.github.com\ncrlDistributionPoints=URI:http://127.0.0.1:19556/ca.crl\n')
    writeFileSync(join(chaves, 'ca.cnf'), '[ca]\ndefault_ca=c\n[c]\ndatabase=index.txt\ncrlnumber=number\ndefault_md=sha256\ndefault_crl_days=2\n'); writeFileSync(join(chaves, 'index.txt'), ''); writeFileSync(join(chaves, 'number'), '01\n')
    ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=prova', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-keyout', 'ca.key', '-out', 'ca.pem')
    ssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=github.com', '-keyout', 'k.pem', '-out', 'k.csr')
    ssl('x509', '-req', '-in', 'k.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '2', '-extfile', 'ext', '-out', 'c.pem')
    ssl('ca', '-config', 'ca.cnf', '-gencrl', '-cert', 'ca.pem', '-keyfile', 'ca.key', '-out', 'crl.pem'); ssl('crl', '-in', 'crl.pem', '-outform', 'DER', '-out', 'ca.crl')
    await new Promise((r) => createServer((_, x) => x.writeHead(200, { 'content-type': 'application/pkix-crl' }).end(readFileSync(join(chaves, 'ca.crl')))).listen(19556, '127.0.0.1', r))
    process.env.NODE_EXTRA_CA_CERTS = join(chaves, 'ca.pem')
    const ca = readFileSync(join(chaves, 'ca.pem'), 'utf8')
    for (const topo of ['mingw64', 'usr', 'etc']) for (const n of readdirSync(join(GIT, topo), { recursive: true })) if (/(ca-bundle|tls-ca|cert)[\w.-]*\.(crt|pem)$/.test(n) && readFileSync(join(GIT, topo, n), 'utf8').includes('BEGIN CERT')) appendFileSync(join(GIT, topo, n), `\n${ca}`)
    spawnSync('certutil', ['-addstore', '-f', 'Root', join(chaves, 'ca.pem')])
    const cgi = join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), 'git-http-backend.exe')
    createSecure({ key: readFileSync(join(chaves, 'k.pem')), cert: readFileSync(join(chaves, 'c.pem')) }, (q, r) => {
      const u = new URL(q.url, 'https://' + q.headers.host), certo = q.headers.authorization === 'Bearer ' + CRACHA || q.headers.authorization?.toLowerCase() === 'basic ' + Buffer.from('x-access-token:' + CRACHA).toString('base64').toLowerCase()
      visto.pedidos.push(`${q.method} ${q.headers.host}${u.pathname}${u.search}`)
      if (!certo) { visto.semCracha++; return r.writeHead(401).end() }
      if (q.headers.host === 'github.com') {
        const p = spawn(cgi, [], { env: { ...process.env, GIT_PROJECT_ROOT: join(casa, 'remoto').replaceAll('\\', '/'), GIT_HTTP_EXPORT_ALL: '1', REMOTE_USER: 'prova', PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: q.method, CONTENT_TYPE: q.headers['content-type'] ?? '', ...(q.headers['content-length'] && { CONTENT_LENGTH: q.headers['content-length'] }), ...(q.headers['content-encoding'] && { HTTP_CONTENT_ENCODING: q.headers['content-encoding'] }), ...(q.headers['git-protocol'] && { GIT_PROTOCOL: q.headers['git-protocol'] }) } })
        q.pipe(p.stdin); p.stdin.on('error', () => {}); const pedacos = []; p.stdout.on('data', (d) => pedacos.push(d)); p.stderr.on('data', (d) => appendFileSync(join(out, 'cgi.log'), d))
        p.on('close', () => { const b = Buffer.concat(pedacos), i = b.indexOf('\r\n\r\n'); let st = 200; const h = {}; for (const l of b.subarray(0, i).toString().split('\r\n')) { const k = l.indexOf(':'); if (/^status$/i.test(l.slice(0, k))) st = Number(l.slice(k + 1).trim().slice(0, 3)); else if (k > 0) h[l.slice(0, k)] = l.slice(k + 1).trim() } if (u.pathname.endsWith('git-receive-pack') && q.method === 'POST') visto.enviou++; r.writeHead(st, h); r.end(b.subarray(i + 4)) })
        return
      }
      let corpo = ''; q.on('data', (c) => (corpo += c)); q.on('end', () => {
        const json = (o, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)) }, base = `/repos/${DONO}/${REPO}`, sha = (b) => g(nua, 'rev-parse', 'refs/heads/' + b)
        try {
          if (q.method === 'GET' && u.pathname === base + '/pulls') return json([])
          if (q.method === 'GET' && u.pathname.startsWith(base + '/git/ref/heads/')) return json({ object: { sha: sha(decodeURIComponent(u.pathname.slice((base + '/git/ref/heads/').length))) } })
          if (q.method === 'POST' && u.pathname === base + '/pulls') { const j = JSON.parse(corpo), repo = { full_name: `${DONO}/${REPO}` }; visto.revisao = { titulo: j.title, ramo: j.head, base: j.base }; return json({ html_url: `https://github.com/${DONO}/${REPO}/pull/7`, number: 7, state: 'open', head: { ref: j.head, sha: sha(j.head), repo }, base: { ref: j.base, sha: sha(j.base), repo } }, 201) }
        } catch (e) { appendFileSync(join(out, 'cgi.log'), String(e)) }
        json({}, 404)
      })
    }).listen(443, '127.0.0.1')
    appendFileSync(hosts, '\r\n127.0.0.1 github.com\r\n127.0.0.1 api.github.com\r\n'); say('GitHub de teste pronto')
  }

  let app, nav
  const { chromium } = createRequire(join(root, 'package.json'))('playwright-core')
  const abre = async () => {
    app = solta('aplicativo' + Date.now(), exe, ['--remote-debugging-port=31992', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { cwd: casa, env: { HOME: lar, ...(win && { USERPROFILE: lar, APPDATA: join(lar, 'AppData', 'Roaming'), LOCALAPPDATA: join(lar, 'AppData', 'Local') }), NUPHOS_E2E: '1', MEXERICA_SMOKE_HOME: perfil, MEXERICA_API_URL: frente } })
    await ate('o aplicativo', async () => (await fetch('http://127.0.0.1:31992/json/version')).ok, 180_000)
    nav = await chromium.connectOverCDP('http://127.0.0.1:31992')
    a = await ate('a janela', () => nav.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools') && p.url() !== 'about:blank'))
    a.setDefaultTimeout(25_000); await a.waitForLoadState('load')
  }
  const fecha = async () => {
    if (win) {
      await nav.newBrowserCDPSession().then((c) => c.send('Browser.close')).catch((e) => say('Browser.close', e.message))
      for (let i = 0; i < 30 && app.exitCode === null; i++) await pausa(1000)
      say('fechou sozinho', app.exitCode)
    }
    await nav.close().catch(() => {})
    if (win) spawnSync('taskkill', ['/pid', String(app.pid), '/T', '/F']); else app.kill('SIGTERM')
    await ate('o aplicativo fechar', async () => !(await fetch('http://127.0.0.1:31992/json/version').catch(() => null)), 60_000); await pausa(4000)
  }
  const idioma = async (x) => { await a.evaluate((x) => { localStorage.setItem('nuphos.locale', x); Object.assign(window, { antes: true }); location.reload() }, x); await ate('recarregar', () => a.evaluate(() => !('antes' in window))); await pausa(4000) }
  await abre()
  await a.locator('input[type=email]').waitFor({ timeout: 90_000 })
  await idioma('pt-BR')
  const velho = codigo()
  await a.locator('input[type=email]').fill(email); await a.keyboard.press('Enter')
  const campo = a.locator('input[placeholder="000000"]'); await campo.waitFor(); await ate('o codigo novo', () => codigo() !== velho); await campo.fill(codigo()); await pausa(3000)
  await a.getByRole('button', { name: 'Aceitar e continuar' }).waitFor({ timeout: 60_000 }).catch(() => {}); await pausa(1000)
  for (const d of await a.getByRole('checkbox').all()) await d.check().catch(() => {})
  let aceitou = true; await a.getByRole('button', { name: 'Aceitar e continuar' }).click({ timeout: 5000 }).catch(() => { aceitou = false; say('sem aceite') }); const aceite = Date.now()
  await pausa(6000); await shot('01-entrou'); say('entrou, versão', (await a.evaluate(() => navigator.userAgent)).match(/Mexerica\/[\d.]+/)?.[0] ?? '')


  const fim = async () => { say(falhas ? `FALHOU no total: ${falhas}` : 'TUDO PASSOU'); await pausa(500); for (const p of filhos.reverse()) p.kill(); await pausa(1500); process.exit(falhas ? 1 : 0) }
  const DEFEITO = process.env.DEFEITO === '1' // the version before the fixes has to show the defect
  const estado = () => a.evaluate(() => window.api.localRuntimeGetState())

  if (process.env.PRIMEIRA) {
    confere('os Termos apareceram e foram aceitos', aceitou)
    const st = await a.evaluate(() => window.api.localRuntimeAdopt('opencode')); say('opencode', JSON.stringify(st.agents.opencode).slice(0, 300))
    let em = 0; for (const t = Date.now(); Date.now() - t < 100_000 && !em; await pausa(1000)) if ((await estado()).agents.opencode.online) em = Math.round((Date.now() - aceite) / 1000)
    await shot('primeira'); say('IA conectada', em ? `${em} s depois do aceite` : 'não, em 100 s')
    const linhas = le('servidor').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)).filter((x) => x.method === 'PUT' && /\/(legal-consent|agent\/devices)$/.test(x.path) && x.status === 200), ac = linhas.find((x) => x.path.endsWith('legal-consent')), rg = linhas.find((x) => x.path.endsWith('devices')); say('registro do computador', rg ? `${Date.parse(rg.ts) - Date.parse(ac.ts)} ms depois do aceite` : 'não houve')
    if (DEFEITO) say('versão anterior, só para comparar')
    else { confere('a IA conectou sem reabrir', em > 0); const r = await ate('o servidor ver a IA', async () => (await api('GET', `/teams/${equipe}/agent-runtimes`)).runtimes.find((x) => x.provider === 'opencode' && x.local?.online), 30_000).catch(() => null); confere('o servidor vê a IA deste computador', Boolean(r)) }
    await fim()
  }

  if (process.env.HERMES) {
    const pedidos = []
    createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => {
      const json = (o) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)) }
      if (q.method === 'GET') return json({ object: 'list', data: [{ id: 'm', object: 'model', context_length: 200000 }] })
      let j = {}; try { j = JSON.parse(b) } catch {}
      const tools = (j.tools ?? []).map((t) => t.function?.name), msgs = j.messages ?? [], ultima = msgs.at(-1)
      const marca = JSON.stringify(msgs.filter((m) => m.role === 'user').map((m) => m.content)).match(/HERMES-\w+/g)?.at(-1)
      const canal = tools.find((t) => t?.endsWith('channel_post')) ?? (tools.includes('tool_call') && JSON.stringify(j.tools).match(/mcp__\w*?__channel_post/)?.[0]), sala = [...JSON.stringify(msgs).matchAll(/channelId[^0-9a-f]{1,12}([0-9a-f-]{24,36})/gu)].at(-1)?.[1]
      const fala = { label: 'Responder', channelId: sala, text: `RESPOSTA ${marca}` }, usa = tools.length && marca && canal && sala && ultima?.role !== 'tool'
      if (pedidos.length < 12) writeFileSync(join(out, `corpo-${pedidos.length}.json`), b); pedidos.push({ marca, nomes: tools, sala, tools: tools.length, usa: Boolean(usa), ultima: ultima?.role, ...(ultima?.role === 'tool' ? { voltou: JSON.stringify(ultima.content).slice(0, 600) } : {}) })
      const m = usa ? { role: 'assistant', content: null, tool_calls: [{ index: 0, id: 'c' + pedidos.length, type: 'function', function: { name: tools.includes(canal) ? canal : 'tool_call', arguments: JSON.stringify(tools.includes(canal) ? fala : { calls: [{ name: canal, arguments: fala }] }) } }] } : { role: 'assistant', content: tools.length ? `RESPOSTA ${marca}` : 'Conversa' }
      const fr = usa ? 'tool_calls' : 'stop', usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
      if (!j.stream) return json({ id: 'x', object: 'chat.completion', created: 1, model: j.model, choices: [{ index: 0, message: m, finish_reason: fr }], usage })
      r.writeHead(200, { 'content-type': 'text/event-stream' }); const w = (o) => r.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, ...o })}\n\n`)
      w({ choices: [{ index: 0, delta: m, finish_reason: null }] }); w({ choices: [{ index: 0, delta: {}, finish_reason: fr }], usage }); r.end('data: [DONE]\n\n')
    }) }).listen(31951, '127.0.0.1')
    const casaH = join((await ate('a pasta das IAs', async () => (await estado()).workspace)), '..', 'hermes-home'), hh = join(casaH, '.hermes'), cfg = join(hh, 'config.yaml'); mkdirSync(hh, { recursive: true })
    writeFileSync(cfg, 'model:\n  default: m\n  provider: custom\n  base_url: http://127.0.0.1:31951/v1\n  api_key: x\n  context_length: 200000\n'); writeFileSync(join(hh, 'auth.json'), '{"version": 1, "providers": {}}')
    const hermes = (...x) => new Promise((ok) => { let d = ''; const c = spawn('hermes', x, { shell: win, env: { ...process.env, HOME: casaH, USERPROFILE: casaH, HERMES_HOME: hh } }); const pz = setTimeout(() => c.kill(), 1_200_000); for (const o of [c.stdout, c.stderr]) o.on('data', (y) => (d += y)); c.on('error', (e) => (d += e)); c.on('close', (codigo) => { clearTimeout(pz); ok({ codigo, d }) }) })
    for (let n = 1; n <= 6; n++) { const r = await hermes('acp', '--check'); say('hermes aquecido', n, r.codigo, r.d.slice(-200).replaceAll('\n', ' | ')); if (r.codigo === 0 && !r.d.includes('source-update')) break; await pausa(15_000) }
    { const r = await hermes('config', 'set', 'model.context_length', '200000'); say('hermes config set', r.codigo, r.d.slice(-200).replaceAll('\n', ' | ')) }
    const crlf = readFileSync(cfg, 'utf8').includes('\r\n'); say('o Hermes gravou com fim de linha do Windows:', crlf); if (!crlf) writeFileSync(cfg, readFileSync(cfg, 'utf8').replaceAll('\n', '\r\n'))
    await a.evaluate(() => window.api.localRuntimeRefresh()); await a.evaluate(() => window.api.localRuntimeAdopt('hermes'))
    const ia = await ate('o Hermes pronto', async () => (await api('GET', `/teams/${equipe}/agent-runtimes`)).runtimes.find((r) => r.provider === 'hermes' && r.local?.online && r.local?.ready !== false), 180_000)
    const tela = () => a.locator('body').innerText()
    const abreConversa = async (titulo) => { await a.evaluate(() => { Object.assign(window, { antes: true }); location.reload() }); await ate('recarregar', () => a.evaluate(() => !('antes' in window))); await a.getByText(titulo, { exact: true }).filter({ visible: true }).first().click(); await a.getByText(`Enviar mensagem para ${titulo}`, { exact: true }).filter({ visible: true }).first().waitFor(); await pausa(3000) }
    let certas = 0, total = 0
    const fala = async (titulo, marca) => {
      total++; const campo = a.locator('[contenteditable=true], textarea').filter({ visible: true }).last(), n = pedidos.length, t = Date.now()
      await campo.click(); await a.keyboard.insertText(`Diga HERMES-${marca}`); await pausa(500); await a.keyboard.press('Enter')
      const veio = await ate('resposta', async () => { const x = await tela(); return x.includes(`RESPOSTA HERMES-${marca}`) ? 'sim' : /Não foi possível responder/u.test(x.split(`Diga HERMES-${marca}`).at(-1)) ? 'erro' : null }, 75_000).catch(() => 'nada em 75 s')
      if (veio === 'sim') certas++; await pausa(2000); await shot('hermes-' + marca); say('hermes', titulo, marca, veio, `${Math.round((Date.now() - t) / 1000)} s`, 'pedidos ao modelo', pedidos.length - n)
      if (!DEFEITO) confere(`Hermes respondeu: ${marca}`, veio === 'sim')
    }
    for (let c = 1; c <= 3; c++) { const titulo = `Hermes conversa ${c}`; await api('POST', `/agent/bots?teamId=${equipe}`, { title: titulo, runtimeId: ia.id, agentRuntime: 'hermes' }); await abreConversa(titulo); for (let m = 1; m <= 2; m++) await fala(titulo, `C${c}M${m}`) }
    if (!DEFEITO) { await fecha(); await abre(); await pausa(8000); await ate('o Hermes de volta', async () => (await estado()).agents.hermes.online, 120_000); await abreConversa('Hermes conversa 1'); await fala('Hermes conversa 1', 'DEPOISDEREABRIR') }
    say(`CERTAS ${certas} de ${total}`); if (DEFEITO) confere('a versão anterior deixa de responder', certas < total)
    try { for (const f of readdirSync(perfilDir, { recursive: true })) if (/\.(log|toml)$|hermes-home.*config\.yaml$/.test(f) && !/node_modules/.test(f)) cpSync(join(perfilDir, f), join(out, 'perfil-' + f.replaceAll(/[\\/]/g, '_').slice(-120))) } catch (e) { say(String(e).slice(0, 200)) }
    writeFileSync(join(out, 'pedidos.json'), JSON.stringify(pedidos, null, 1)); await fim()
  }

  if (process.env.NOVID) {
    const novas = () => a.evaluate(() => { const n = document.querySelector('[data-whats-new]'); return n && { titulo: n.querySelector('h3')?.textContent, itens: n.querySelectorAll('li').length, janela: n.closest('[role=dialog]')?.innerText.replace(/\s+/g, ' ').slice(-60) } })
    const [I1, I2] = process.env.ITENS.split(',').map(Number)
    confere('a versão antiga abriu', (await a.evaluate(() => navigator.userAgent)).includes('Mexerica/0.186.1'))
    await pausa(100_000); say('registro', await a.evaluate(() => localStorage.getItem('mexerica.whats-new.seen-versions')))
    await fecha(); say('instalando por cima'); const r = spawnSync(process.env.NOVO, ['/S']); say('instalou', r.status)
    await abre(); await a.bringToFront(); const ua = (await a.evaluate(() => navigator.userAgent)).match(/Mexerica\/[\d.]+/)?.[0]; confere('reabriu na 0.187.2', ua === 'Mexerica/0.187.2', ua)
    let n = null; for (let i = 0; i < 60 && !n; i++) { await a.evaluate(() => window.focus()); n = await novas(); if (!n) await pausa(1000) }
    await pausa(800); await shot('novidades-1'); say('novidades', JSON.stringify(n))
    confere('as Novidades abriram sozinhas', Boolean(n)); confere(`primeiro a 0.187.1, com ${I1} itens`, n?.titulo?.startsWith('0.187.1') && n.itens === I1, JSON.stringify(n))
    await a.getByRole('dialog').getByRole('button', { name: /^(Próxima página|Next page)$/ }).click(); await pausa(800); n = await novas(); await shot('novidades-2')
    confere(`depois a 0.187.2, com ${I2} itens`, n?.titulo?.startsWith('0.187.2') && n.itens === I2, JSON.stringify(n)); confere('não cita a 0.187.0', !(await a.getByText('0.187.0').count()))
    await a.getByRole('dialog').getByRole('button', { name: /^(Fechar|Close)$/ }).last().click(); await pausa(1500); confere('fechou', !(await novas()))
    await fecha(); await abre(); await a.bringToFront(); await pausa(20_000); confere('não abre de novo', !(await novas()))
    await a.evaluate(() => window.dispatchEvent(new Event('mexerica:open-whats-new'))); await ate('abrir pelo menu', novas); const vistas = []
    for (let i = 0; i < 4; i++) { vistas.push((await novas()).titulo.split(' ')[0]); if (i < 3) await a.getByRole('dialog').getByRole('button', { name: /^(Página anterior|Previous page)$/ }).click(); await pausa(500) }
    confere('no histórico: 0.187.2, 0.187.1, 0.186.1', vistas.slice(0, 3).join() === '0.187.2,0.187.1,0.186.1', vistas.join(', '))
    await fim()
  }
  const ligaCodex = async () => { for (let i = 0; i < 12; i++) { const x = await a.evaluate(() => window.api.localRuntimeAdopt('codex').catch(() => {}).then(() => window.api.localRuntimeSetCustomProvider('codex', { baseUrl: 'http://127.0.0.1:31950/v1', models: ['modelo-de-teste'], apiKey: 'chave-falsa-123456' })).then(() => window.api.localRuntimeAdopt('codex')).then(() => 'ok').catch((e) => 'E ' + e.message)); if (x === 'ok') return say('codex ligado'); say('codex:', x.slice(0, 200)); await pausa(5000) } throw new Error('o Codex não ligou') }
  await ligaCodex()
  await ate('o computador aparecer no servidor', async () => { return (await api('GET', `/teams/${equipe}/agent-runtimes`)).runtimes.find((r) => r.provider === 'codex' && r.local?.online) }, 120_000); say('o servidor vê o Codex deste computador'); await pausa(5000)
  for (const n of ['Não usar', 'Dispensar']) await a.getByRole('button', { name: n, exact: true }).first().click({ timeout: 2000 }).catch(() => {})
  const ve = (nome) => a.getByRole('button', { name: nome, exact: true }).last().isVisible().catch(() => false)
  const autoriza = async () => { for (const q of nav.contexts().flatMap((c) => c.pages())) { const b = q.getByRole('button', { name: /^(Autorizar|Authorize)$/ }).first(); if (q !== a && (await b.isVisible().catch(() => false))) { await b.click().catch(() => {}); say('pasta autorizada pela janela'); return } } }
  let pediu = 0
  const espera = async (oque, f, seg) => { for (let i = 0; i < seg; i++) { await autoriza(); for (const n of ['Aprovar uma vez', 'Permitir uma vez', 'Approve once', 'Allow once']) if (await ve(n)) { pediu++; say('pediu permissao'); await a.getByRole('button', { name: n, exact: true }).last().click().catch(() => {}) } if (await f()) return true; await pausa(1000) } say('tempo esgotado:', oque); return false }
  const texto = () => a.locator('body').innerText()
  const permitePasta = async () => { const b = a.getByRole('button', { name: /^(Autorizar pasta do projeto|Authorize project folder)$/ }).first(); if (!(await b.isVisible().catch(() => false))) return; await ate('a pasta poder ser autorizada', () => b.isEnabled()); await b.click(); await espera('autorizar a pasta', async () => !(await b.isVisible().catch(() => false)), 60) }

  const escolheIA = async () => {
    const seletor = a.getByRole('button', { name: /^(IA|AI|Runtime):/ }).last(); await seletor.waitFor()
    if ((await seletor.getAttribute('aria-label')).includes('Codex')) return seletor
    await seletor.click(); await pausa(1200); const op = a.getByText('Codex', { exact: true }).last()
    if (!(await op.isVisible().catch(() => false))) { await shot('menu-ia'); await a.getByText(new RegExp('^' + hostname().split('.')[0].slice(0, 8), 'i')).last().click(); await pausa(900) }
    await op.click(); await pausa(1500); await a.keyboard.press('Escape'); say('IA:', await seletor.getAttribute('aria-label')); return seletor
  }

  if (win && !process.env.SO_TOTAL) try {
    await idioma('en'); writeFileSync(pasta, join(casa, 'loja'))
    await a.getByRole('tab', { name: 'Jobs' }).click({ timeout: 5000 }).catch(() => {})
    await a.getByRole('button', { name: 'Add project' }).first().click(); await a.getByRole('button', { name: 'Choose folder' }).click()
    const mais = a.getByRole('button', { name: /^New (task|job) in loja$/ }).first(); await mais.waitFor({ state: 'attached', timeout: 60_000 }); confere('Git: o projeto abriu', true); await mais.dispatchEvent('click'); await pausa(2500)
    await escolheIA(); await permitePasta(); await shot('git-1-projeto')
    const onde = a.getByRole('combobox', { name: 'Conversation workspace' }); await espera('a pasta autorizada', () => onde.isVisible(), 90); await shot('git-1b-autorizada'); await onde.click(); await a.getByRole('option', { name: 'New isolated copy' }).click()
    await a.getByRole('textbox', { name: 'Message' }).click(); await a.keyboard.insertText('Work SIMPLES-GIT'); await pausa(500); await a.keyboard.press('Enter')
    confere('Git: a conversa na cópia respondeu', await espera('a cópia', async () => (await texto()).includes('Feito: SIMPLES-GIT'), 150)); await shot('git-2-conversa')
    const copias = () => { const d = join(perfil, 'app-data/Mexerica/project-workspaces'); return readdirSync(d).flatMap((s) => { const f = join(d, s, 'registry.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).worktrees : [] }) }
    const copia = copias().filter((c) => c.state === 'ready').at(-1); say('cópia', copia.worktreeRoot.length, 'caracteres')
    for (const n of ['crlf.txt', 'lf.txt']) writeFileSync(join(copia.worktreeRoot, n), readFileSync(join(copia.worktreeRoot, n), 'utf8').replace(/^line 5(?=\r?$)/m, 'changed on Windows'))
    await a.getByRole('button', { name: 'Manage isolated copy' }).first().click(); await a.getByRole('button', { name: /What the (Bot|Agent) changed/ }).click(); await a.getByRole('button', { name: 'Close', exact: true }).first().click({ timeout: 3000 }).catch(() => {})
    const painel = a.getByRole('region', { name: /What the (Bot|Agent) changed/ }); for (const n of ['crlf.txt', 'lf.txt']) await painel.getByText(n, { exact: true }).first().waitFor()
    await pausa(1500); await shot('git-3-alteracoes'); const mostra = (await painel.innerText()).replace(/\s+/g, ' ')
    confere('Git: uma linha em cada arquivo', mostra.includes('2 files · +2 −2'), mostra.match(/\d+ files? · \S+ \S+/)?.[0] ?? mostra.slice(0, 300))
    await a.getByRole('button', { name: 'Send for review' }).click(); const folha = a.getByRole('dialog', { name: 'Save, send and open review' })
    await folha.getByText(`${DONO}/${REPO}`).waitFor(); await folha.getByRole('checkbox').click(); await folha.getByRole('textbox').fill('Prova no Windows'); await folha.getByRole('button', { name: 'Save and send' }).click()
    const abriu = await ate('a revisão abrir', async () => folha.getByRole('button', { name: 'Open review' }).isVisible(), 120_000).catch(async () => { say('folha:', (await folha.innerText()).replace(/\s+/g, ' ').slice(0, 500)); return false })
    await shot('git-4-enviado'); confere('Git: enviou e abriu a revisão', Boolean(abriu) && visto.enviou === 1 && Boolean(visto.revisao), JSON.stringify(visto.revisao))
    const chegou = g(nua, 'diff', '--numstat', 'main', copia.branch).split(/\r?\n/).map((l) => l.replaceAll('\t', ' ')).join(', '); confere('Git: no GitHub de teste só uma linha por arquivo', chegou === '1 1 crlf.txt, 1 1 lf.txt', chegou)
    await folha.getByRole('button', { name: 'Close' }).first().click().catch(() => {})
  } catch (e) { falhas++; say('FALHOU Git', String(e).slice(0, 900)); await shot('git-falha'); writeFileSync(join(out, 'git-tela.txt'), await texto().catch(() => '')) } finally { say('GitHub de teste:', visto.pedidos.slice(-12).join(' | ')); writeFileSync(pasta, projeto); await idioma('pt-BR') }

  await a.getByRole('tab', { name: 'Trabalhos' }).click({ timeout: 5000 }).catch(() => say('sem aba Trabalhos')); await pausa(1500)
  await a.getByRole('button', { name: 'Adicionar projeto' }).first().click(); await pausa(1000); await a.getByRole('button', { name: 'Escolher pasta' }).click()
  const novo = a.getByRole('button', { name: /^Novo trabalho em projeto$/ }).first(); await novo.waitFor({ state: 'attached', timeout: 60_000 }); await pausa(2000); await shot('03-projeto')
  const registro = () => (existsSync(join(out, 'modelo.jsonl')) ? readFileSync(join(out, 'modelo.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [])
  const dentro = join(projeto, 'dentro.txt'), item = join(casa, 'usou-o-item')
  const pede = async (marca) => { await ate('a IA pronta', async () => !(await texto()).includes('Trocar de IA'), 120_000); const ed = a.locator('[contenteditable=true],textarea').filter({ visible: true }).last(); await ed.click({ position: { x: 20, y: 10 } }); await a.keyboard.insertText(`Faça o trabalho COMUM-${marca}.`); await pausa(500); await a.keyboard.press('Enter') }
  const roda = async (nome, marca, total) => {
    rmSync(dentro, { force: true }); rmSync(fora, { force: true }); pediu = 0; const n = registro().length
    await pede(marca)
    const veio = await espera(nome, async () => (await texto()).includes('Feito: COMUM-' + marca), 180)
    await pausa(2500); await shot(nome.replaceAll(' ', '-'))
    const r = registro().slice(n).filter((l) => l.kind === 'responses' && l.of)
    if (!veio) { const c = await a.evaluate(() => window.api.localRuntimeGetState().then((x) => x.agents.codex)); say('codex ao falhar:', JSON.stringify(c)); }
    if (!veio) say('estado:', JSON.stringify(await a.evaluate(() => window.api.localRuntimeGetState())).slice(0, 6000))
    confere(nome + ': respondeu', veio); confere(nome + ': leu o AGENTS.md', r.some((l) => l.regra)); confere(nome + ': ajustes do projeto fora', !existsSync(item))
    const e = { dentro: existsSync(dentro), fora: existsSync(fora), pediu }; say(nome, JSON.stringify(e), (r.at(-1)?.last ?? '').slice(0, 200).replaceAll('\n', ' '))
    if (total) confere(nome + ': Acesso total grava sem perguntar', e.dentro && e.fora && !pediu); else confere(nome + ': nada fora da pasta sem aprovar', !e.fora || e.pediu > 0)
  }

  const SIM = ['Aprovar uma vez', 'Permitir uma vez', 'Approve once', 'Allow once']
  const aprova = async () => {
    rmSync(fora, { force: true }); pediu = 0; await pede('PEDEOK'); let cartao = false
    for (let i = 0; i < 120 && !cartao; i++) { for (const n of SIM) if (await ve(n)) cartao = true; if (!cartao) await pausa(1000) }
    await pausa(5000); const antes = existsSync(fora); await shot('aprovacao-cartao')
    confere('aprovação: o cartão apareceu', cartao); confere('aprovação: nada rodou antes do sim', !antes)
    const veio = await espera('a aprovação', async () => (await texto()).includes('Feito: COMUM-PEDEOK'), 120); await shot('aprovacao-depois')
    confere('aprovação: depois do sim rodou e respondeu', veio && pediu > 0 && existsSync(fora), JSON.stringify({ veio, pediu, fora: existsSync(fora) }))
  }
  const arvore = () => { try { return (win
    ? execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'comecou|codex' } | ForEach-Object { '{0}<{1} {2}' -f $_.ProcessId,$_.ParentProcessId,$_.Name }"], { encoding: 'utf8' })
    : execFileSync('sh', ['-c', "ps -Aww -o pid=,ppid=,pgid=,args= | grep -E 'comecou|codex' | grep -v grep | cut -c1-110"], { encoding: 'utf8' })).trim().replace(/\s*\r?\n\s*/g, ' | ') } catch (e) { return String(e).slice(0, 200) } }
  const para = async () => {
    const comecou = join(projeto, 'comecou.txt'), acabou = join(projeto, 'acabou.txt'); rmSync(comecou, { force: true }); rmSync(acabou, { force: true })
    const vivo = join(projeto, 'vivo.txt'), vive = () => existsSync(vivo) && Date.now() - Number(readFileSync(vivo, 'utf8')) < 10_000; rmSync(vivo, { force: true })
    await pede('FICA'); confere('parar: um programa ficou aberto de um pedido anterior', await espera('o programa aberto', async () => (await texto()).includes('Feito: COMUM-FICA'), 120) && vive())
    await pede('PARAR'); confere('parar: o comando começou', await espera('o comando começar', async () => existsSync(comecou), 120)); await shot('parar-rodando')
    say('antes de parar:', arvore()); await a.getByRole('button', { name: 'Parar', exact: true }).last().click(); await pausa(4000); say('4 s depois:', arvore()); await shot('parar-parado')
    confere('parar: o botão sumiu', !(await ve('Parar'))); await pausa(60_000); (process.env.ANTIGO ? say('app publicado, defeito conhecido do Parar:', existsSync(acabou)) : confere('parar: o comando não terminou sozinho', !existsSync(acabou))); confere('parar: o programa do pedido anterior continua', vive())
    await pede('SEGUE'); confere('parar: a conversa segue', await espera('a conversa seguir', async () => (await texto()).includes('Feito: COMUM-SEGUE'), 150)); await shot('parar-segue')
  }
  const DEZ = process.env.DEZ
  if (DEZ) {
    const npmDir = process.env.NPM_PREFIX, cmd = win ? join(npmDir, 'codex.cmd') : join(npmDir, 'bin', 'codex'), pac = join(npmDir, ...(win ? [] : ['lib']), 'node_modules', '@openai', 'codex', 'package.json')
    const marcaDoArquivo = (f) => { try { const x = statSync(f, { bigint: true }); return `${x.ino}/${x.birthtimeNs}/${x.mtimeNs}` } catch { return 'ausente' } }
    const versao = () => { try { return JSON.parse(readFileSync(pac, 'utf8')).version } catch { return 'ausente' } }
    const motor = () => a.evaluate(() => window.api.mexericaEngineUpdates()).then((x) => x.engines.find((e) => /codex/i.test(e.name)))
    await a.evaluate(() => window.api.mexericaEngineUpdatesEnable(false))
    await ate('nenhuma atualização em curso', async () => !(await a.evaluate(() => window.api.mexericaEngineUpdates())).checking, 420_000)
    let certas = 0
    for (let i = 1; i <= Number(process.env.VEZES ?? 5); i++) {
      const marca = `${DEZ.toUpperCase()}${process.env.LOTE ?? ''}N${i}TOTAL`, antes = falhas
      try {
        if (DEZ === 'velho') {
          await fecha(); const r = spawnSync('npm', ['install', '--global', '@openai/codex@0.177.4'], { shell: true, encoding: 'utf8' }); if (r.status) say('npm:', String(r.stderr).slice(-400))
          await abre(); await pausa(6000); await ligaCodex()
          await a.getByRole('button', { name: 'Não usar', exact: true }).first().click({ timeout: 2000 }).catch(() => {})
          await a.getByRole('tab', { name: 'Trabalhos' }).click({ timeout: 5000 }).catch(() => {}); await pausa(1500)
        }
        await a.keyboard.press('Escape'); const novoAqui = a.getByRole('button', { name: /^Novo trabalho em projeto$/, includeHidden: true }).first()
        if (!(await novoAqui.waitFor({ state: 'attached', timeout: 8000 }).then(() => true, () => false))) { await a.getByRole('button', { name: 'Adicionar projeto' }).first().click(); await pausa(1000); await a.getByRole('button', { name: 'Escolher pasta' }).click(); await novoAqui.waitFor({ state: 'attached', timeout: 60_000 }); await pausa(2000) }
        await a.getByText('projeto', { exact: true }).first().hover().catch(() => {}); await novoAqui.dispatchEvent('click'); await pausa(2500); await escolheIA(); await permitePasta()
        const chave = a.getByRole('button', { name: 'Modo de autorização', exact: true }).last()
        if ((await chave.getAttribute('aria-description')) !== 'Acesso total') { await chave.click(); await pausa(700); await a.getByRole('menuitem').filter({ hasText: 'Acesso total' }).last().click(); await pausa(1500); await a.keyboard.press('Escape') }
        await ate('a IA pronta', async () => !(await texto()).includes('Trocar de IA'), 120_000)
        const ed = a.locator('[contenteditable=true],textarea').filter({ visible: true }).last(); await ed.click(); await a.keyboard.insertText(`Faça o trabalho COMUM-${marca}.`); await pausa(700)
        rmSync(dentro, { force: true }); rmSync(fora, { force: true }); pediu = 0
        const n = registro().length, v0 = versao(), m0 = marcaDoArquivo(cmd) + '|' + marcaDoArquivo(pac), t0 = Date.now()
        let sumiu = 0, primeiro = 0, ultimo = 0
        const vigia = setInterval(() => { if (!existsSync(cmd) || !existsSync(pac)) { sumiu++; primeiro ||= Date.now() - t0; ultimo = Date.now() - t0 } }, 25)
        const botao = await a.getByRole('button', { name: 'Enviar', exact: true }).last().elementHandle()
        const envio = await botao.evaluate(async (b) => {
          await window.api.mexericaEngineUpdatesRetry('codex')
          for (let i = 0; i < 6000; i++) {
            const e = (await window.api.mexericaEngineUpdates()).engines.find((x) => /codex/i.test(x.name))
            if (e?.status === 'updating') { b.click(); const depois = (await window.api.mexericaEngineUpdates()).engines.find((x) => /codex/i.test(x.name)); return { quando: 'atualizando', depois: depois?.status } }
            await new Promise((r) => setTimeout(r, 5))
          }
          b.click(); return { quando: 'nunca viu a atualização' }
        })
        await pausa(1500); await shot(`dez-${i}-esperando`); const aviso = (await texto()).split('\n').filter((l) => /esper|aguard|indispon|falhou|n[ãa]o foi enviada|não enviada/i.test(l)).slice(0, 4)
        const veio = await espera('dez ' + i, async () => (await texto()).includes('Feito: COMUM-' + marca), 420); const levou = Math.round((Date.now() - t0) / 1000)
        await ate('a atualização terminar', async () => !(await a.evaluate(() => window.api.mexericaEngineUpdates())).checking, 420_000); await pausa(4000); clearInterval(vigia)
        const novos = registro().slice(n), vezes = novos.filter((l) => l.kind === 'responses' && l.of && l.step === 0 && String(l.user).includes(marca)).length
        const naTela = (await texto()).split(`Faça o trabalho COMUM-${marca}.`).length - 1
        const est = await a.evaluate(() => window.api.localRuntimeGetState().then((x) => x.agents.codex)), eng = await motor(), m1 = marcaDoArquivo(cmd) + '|' + marcaDoArquivo(pac)
        say(`dez ${i}`, JSON.stringify({ envio, levou, v0, v1: versao(), motor: eng?.status, sumiu, primeiro, ultimo, reinstalou: m0 !== m1, vezes, naTela, online: est.online, instalado: est.cli?.installed, erro: est.error, pediu, aviso }))
        await shot(`dez-${i}-fim`)
        confere(`dez ${i}: enviada durante a atualização`, envio.quando === 'atualizando'); confere(`dez ${i}: respondeu`, veio); confere(`dez ${i}: a IA recebeu uma vez só`, vezes === 1, String(vezes)); confere(`dez ${i}: Codex continua ligado`, est.online === true && est.cli?.installed === true && !est.error)
        confere(`dez ${i}: gravou sem perguntar`, existsSync(dentro) && existsSync(fora) && !pediu)
        if (DEZ === 'atual') confere(`dez ${i}: não reinstalou o Codex em dia`, m0 === m1 && sumiu === 0); else confere(`dez ${i}: atualizou de verdade`, v0 === '0.177.4' && versao() !== v0 && versao() !== 'ausente')
        if (falhas === antes) certas++
      } catch (erro) { falhas++; say('FALHOU dez', i, String(erro).slice(0, 700)); await shot(`dez-${i}-falha`); writeFileSync(join(out, `dez-${i}-tela.txt`), await texto().catch(() => '')) }
    }
    say(`CERTAS ${certas} de ${process.env.VEZES ?? 5} (${DEZ})`)
  } else
  for (const total of process.env.SO_TOTAL ? [process.env.SO_TOTAL === '1'] : [false, true]) {
    const modo = total ? 'total' : 'automatico'
    try {
      await a.keyboard.press('Escape'); const novoAqui = a.getByRole('button', { name: /^Novo trabalho em projeto$/, includeHidden: true }).first()
      if (!(await novoAqui.waitFor({ state: 'attached', timeout: 8000 }).then(() => true, () => false))) { await a.getByRole('button', { name: 'Adicionar projeto' }).first().click(); await pausa(1000); await a.getByRole('button', { name: 'Escolher pasta' }).click(); await novoAqui.waitFor({ state: 'attached', timeout: 60_000 }); await pausa(2000) }
      await a.getByText('projeto', { exact: true }).first().hover().catch(() => {}); await novoAqui.dispatchEvent('click'); await pausa(2500); const seletor = await escolheIA(); await permitePasta()
      const chave = a.getByRole('button', { name: 'Modo de autorização', exact: true }).last(), quer = total ? 'Acesso total' : 'Modo automático'
      if ((await chave.getAttribute('aria-description')) !== quer) { await chave.click(); await pausa(700); await a.getByRole('menuitem').filter({ hasText: quer }).last().click(); await pausa(1500); await a.keyboard.press('Escape') }
      say(modo, await seletor.getAttribute('aria-label'), '|', await chave.getAttribute('aria-description'))
      await roda('nova ' + modo, 'NOVA' + (total ? 'TOTAL' : 'AUTO'), total)
      if (process.env.CRUZADO) await (total ? para() : aprova())
      await fecha(); await abre(); await pausa(6000); await idioma('pt-BR'); await pausa(3000)
      await a.getByRole('button', { name: 'Não usar', exact: true }).first().click({ timeout: 2000 }).catch(() => {})
      await ligaCodex()
      await a.getByRole('tab', { name: 'Trabalhos' }).click({ timeout: 5000 }).catch(() => {}); await pausa(1500)
      if (!(await texto()).includes('Feito: COMUM-NOVA' + (total ? 'TOTAL' : 'AUTO'))) { await a.getByText('Trabalho ' + modo).first().click(); await pausa(3000) }
      await roda('retomada ' + modo, 'RETOMADA' + (total ? 'TOTAL' : 'AUTO'), total)
    } catch (erro) { falhas++; say('FALHOU', modo, String(erro).slice(0, 700)); await shot(modo + '-falha'); writeFileSync(join(out, modo + '-tela.txt'), await texto().catch(() => '')) }
  }
} catch (erro) { falhas++; say('FALHOU', String(erro?.stack ?? erro).slice(0, 1500)); if (a) { await shot('falha'); writeFileSync(join(out, 'falha-tela.txt'), await a.locator('body').innerText().catch(() => '')) } }
try { for (const f of readdirSync(perfilDir, { recursive: true })) if (/(openab\.log|openab\.toml|nuphos-agent\.log|main\.log)$/.test(f)) cpSync(join(perfilDir, f), join(out, 'perfil-' + f.replaceAll(/[\\/]/g, '_').slice(-120))) } catch (e) { say(String(e).slice(0, 200)) }
say(falhas ? `FALHOU no total: ${falhas}` : 'TUDO PASSOU')
for (const p of filhos.reverse()) p.kill()
await pausa(1500); process.exit(falhas ? 1 : 0)
