// The machine of the proof: dependencies, the Desktop, a database, the server and the app open,
// signed in with a disposable account. No secret and no real AI.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  appendFileSync,
  chmodSync,
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const root = resolve(import.meta.dirname, '../../../../..')
export const desktop = join(root, 'apps/desktop')
const backend = join(root, 'apps/backend')
const win = process.platform === 'win32'
const CI = Boolean(process.env.GITHUB_ACTIONS)
const temp = process.env.RUNNER_TEMP ?? join(homedir(), '.capy/work/prova-tmp')
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export async function until(name, f, ms = 60_000) {
  let error
  for (const end = Date.now() + ms; Date.now() < end; await wait(500)) {
    const v = await Promise.resolve()
      .then(f)
      .catch((e) => void (error = e))
    if (v) return v
  }
  throw new Error(`nunca aconteceu: ${name} ${error ?? ''}`)
}

export function reporter(out) {
  mkdirSync(out, { recursive: true })
  const t0 = Date.now()
  return (...x) => {
    const line = `${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s ${x.join(' ')}`
    console.log(line)
    appendFileSync(join(out, 'passos.log'), line + '\n')
  }
}

const sh = (c, cwd = root, env = {}) =>
  execFileSync(c, { cwd, stdio: 'inherit', shell: true, env: { ...process.env, ...env } })
const globalRoot = () => execFileSync('npm root -g', { shell: true }).toString().trim()

async function install(say) {
  sh('git sparse-checkout disable')
  sh('npm install --global pnpm@10 bun@1.4.4 @anthropic-ai/claude-code')
  for (const f of ['bun/install.js', '@anthropic-ai/claude-code/install.cjs']) {
    const file = join(globalRoot(), f)
    // bun's own installer complains on a runner where npm already put the program in place.
    if (existsSync(file))
      try {
        execFileSync(process.execPath, [file], { cwd: join(file, '..'), stdio: 'inherit' })
      } catch {
        say('instalador', f, 'falhou')
      }
  }
  for (const c of ['bun', 'claude'])
    say(
      c,
      execFileSync(c + ' --version', { shell: true })
        .toString()
        .trim(),
    )
  await Promise.all(
    [
      ['bun install --frozen-lockfile --ignore-scripts', root],
      ['bun install --frozen-lockfile', backend],
      ['pnpm install --frozen-lockfile', desktop],
    ].map(
      ([c, cwd]) =>
        new Promise((ok, no) =>
          spawn(c, { cwd, shell: true, stdio: 'inherit' }).on('exit', (n) =>
            n ? no(new Error(c)) : ok(),
          ),
        ),
    ),
  )
  sh('node node_modules/electron/install.js', desktop)
  say('dependencias prontas')
}

async function database(spawnLogged, casa) {
  const exe = win ? '.exe' : ''
  const mongod = join(temp, 'mongod' + exe)
  if (!existsSync(mongod)) {
    const [folder, name, ext] = win
      ? ['windows', 'mongodb-windows-x86_64-8.0.32', 'zip']
      : process.platform === 'darwin'
        ? ['osx', 'mongodb-macos-arm64-8.0.32', 'tgz']
        : ['linux', 'mongodb-linux-x86_64-ubuntu2404-8.0.32', 'tgz']
    const pack = join(temp, 'mongo.' + ext)
    sh(`curl -fsSL -o "${pack}" https://fastdl.mongodb.org/${folder}/${name}.${ext}`)
    mkdirSync(join(temp, 'mongo'), { recursive: true })
    execFileSync(win ? join(process.env.SystemRoot, 'System32/tar.exe') : 'tar', [
      '-xf',
      pack,
      '-C',
      join(temp, 'mongo'),
    ])
    cpSync(join(temp, 'mongo', readdirSync(join(temp, 'mongo'))[0], 'bin', 'mongod' + exe), mongod)
  }
  const dir = join(casa, 'banco')
  mkdirSync(dir, { recursive: true })
  spawnLogged('mongo', mongod, [
    '--bind_ip',
    '127.0.0.1',
    '--port',
    '27971',
    '--dbpath',
    dir,
    '--replSet',
    'rs0',
  ])
  const { MongoClient } = createRequire(join(backend, 'package.json'))('mongodb')
  const uri = 'mongodb://127.0.0.1:27971/?directConnection=true'
  const client = await until('o banco', () =>
    new MongoClient(uri, { serverSelectionTimeoutMS: 1500 }).connect(),
  )
  await client
    .db('admin')
    .command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27971' }] } })
  await until(
    'o banco primario',
    async () => (await client.db('admin').command({ hello: 1 })).isWritablePrimary,
  )
  await client.close()
  return uri
}

// Attachments need a file store: the same RustFS the repository's scenarios use, on this machine.
async function storage(spawnLogged, casa) {
  const win = process.platform === 'win32'
  let rustfs = process.env.RUSTFS
  if (!rustfs) {
    const name = win
      ? 'windows-x86_64'
      : process.platform === 'darwin'
        ? 'macos-aarch64'
        : 'linux-x86_64-musl'
    const dir = join(temp, 'rustfs')
    mkdirSync(dir, { recursive: true })
    rustfs = join(dir, win ? 'rustfs.exe' : 'rustfs')
    if (!existsSync(rustfs)) {
      const pack = join(temp, 'rustfs.zip')
      sh(
        `curl -fsSL -o "${pack}" https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-${name}-v1.0.0.zip`,
      )
      execFileSync('python3', [
        '-c',
        'import sys,zipfile;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])',
        pack,
        dir,
      ])
      if (!win) chmodSync(rustfs, 0o755)
    }
  }
  const data = join(casa, 'arquivos')
  mkdirSync(data, { recursive: true })
  const id = 'prova-local',
    key = 'prova-local-sem-valor-em-lugar-nenhum'
  const endpoint = 'http://127.0.0.1:31960'
  spawnLogged('armazenamento', rustfs, ['server', data], {
    env: {
      RUSTFS_ACCESS_KEY: id,
      RUSTFS_SECRET_KEY: key,
      RUSTFS_ADDRESS: '127.0.0.1:31960',
      RUSTFS_CONSOLE_ENABLE: 'false',
    },
  })
  for (const bucket of ['prova-arquivos', 'prova-skills'])
    await until('o armazenamento', () => {
      const put = spawnSync(
        'curl',
        [
          '-s',
          '-o',
          join(temp, 'bucket.txt'),
          '-w',
          '%{http_code}',
          '-X',
          'PUT',
          '-H',
          'x-amz-content-sha256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
          '--aws-sigv4',
          'aws:amz:us-east-1:s3',
          '--user',
          `${id}:${key}`,
          `${endpoint}/${bucket}`,
        ],
        { encoding: 'utf8' },
      )
      return ['200', '409'].includes(put.stdout)
    })
  const store = (prefix, bucket) => ({
    [`${prefix}_BUCKET`]: bucket,
    [`${prefix}_S3_ACCESS_KEY_ID`]: id,
    [`${prefix}_S3_SECRET_ACCESS_KEY`]: key,
    [`${prefix}_S3_ENDPOINT`]: endpoint,
  })
  return {
    ...store('ATLAS_SKILLS', 'prova-skills'),
    NUPHOS_FILE_TRANSFER_S3_BUCKET: 'prova-arquivos',
    NUPHOS_FILE_TRANSFER_S3_ACCESS_KEY_ID: id,
    NUPHOS_FILE_TRANSFER_S3_SECRET_ACCESS_KEY: key,
    NUPHOS_FILE_TRANSFER_S3_ENDPOINT: endpoint,
    NUPHOS_FILE_TRANSFER_S3_PUBLIC_ENDPOINT: endpoint,
  }
}

export async function bench(out, say) {
  mkdirSync(temp, { recursive: true })
  const children = []
  const spawnLogged = (name, c, args, { cwd = root, env = {} } = {}) => {
    const log = createWriteStream(join(out, name + '.log'), { flags: 'a' })
    const p = spawn(c, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    p.stdout.pipe(log, { end: false })
    p.stderr.pipe(log, { end: false })
    p.on('exit', (code) => say(name, 'saiu', code))
    children.push(p)
    return p
  }
  // On Windows a plain kill leaves the app's children behind.
  const end = async (p) => {
    if (p.exitCode !== null || p.signalCode !== null) return
    const gone = new Promise((done) => p.once('exit', done))
    if (win) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'])
    else p.kill()
    if (await Promise.race([gone.then(() => true), wait(15_000)])) return
    p.kill('SIGKILL')
    await gone
  }
  const stop = async () => {
    for (const p of [...children].reverse()) await end(p)
  }
  if (CI) await install(say)
  const target = `${process.platform}-${process.arch}`
  if (!process.env.PULA_BUILD) {
    // Without OPENAB the agent on the computer is built from apps/runtime/openab of this commit.
    const openab = process.env.OPENAB ? ` --openab "${process.env.OPENAB}"` : ''
    // --require also demands the Mac screen's WebRTC peer, which needs Go and this proof never uses.
    const require = process.platform === 'darwin' ? '' : ' --require'
    // The agent's release profile (full LTO) takes over 20 of the job's 40 minutes; the proof skips it.
    sh(`node local-runtime/prepare.mjs --targets ${target}${require}${openab}`, desktop, {
      CARGO_PROFILE_RELEASE_LTO: 'false',
      CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '16',
      CARGO_PROFILE_RELEASE_OPT_LEVEL: '1',
    })
    say('agente local montado')
  }
  const screens = join(temp, 'telas')
  if (!process.env.PULA_BUILD)
    sh(`node node_modules/vite/bin/vite.js build --mode e2e --outDir "${screens}"`, desktop, {
      NUPHOS_E2E: '1',
    })
  say('aplicativo montado')

  const casa = join(CI ? homedir() : temp, 'prova-projeto')
  rmSync(casa, { recursive: true, force: true })
  const uri = await database(spawnLogged, casa)
  const files = await storage(spawnLogged, casa)
  const url = 'http://127.0.0.1:31990'
  const bun = win ? join(globalRoot(), 'bun/bin/bun.exe') : 'bun'
  spawnLogged(
    'telas',
    process.execPath,
    [
      join(desktop, 'node_modules/vite/bin/vite.js'),
      'preview',
      '--port',
      '31901',
      '--strictPort',
      '--outDir',
      screens,
    ],
    { cwd: desktop, env: { NUPHOS_E2E: '1', NUPHOS_API_URL: url } },
  )
  await until('as telas', async () => (await fetch('http://localhost:31901/')).ok)

  // One server at a time, each with a database of its own, from this checkout or another.
  let log
  let server
  const startServer = async (name, { from = root, talk = false } = {}) => {
    if (server) await end(server)
    const { backendEnv } = await import(
      pathToFileURL(join(from, 'scripts/e2e/backend-env.ts')).href
    )
    log = join(out, `servidor-${name}.log`)
    server = spawnLogged(
      `servidor-${name}`,
      bun,
      ['run', '--preload', join(from, 'scripts/e2e/cli-release-stub.ts'), 'src/index.ts'],
      {
        cwd: join(from, 'apps/backend'),
        env: {
          ...backendEnv(31990, url, uri),
          ...files,
          MONGODB_DB: `prova_${name}`,
          // The project's conversation ships off: on only where the proof asks for it.
          ...(talk ? { MEXERICA_PROJECT_TALK: 'true' } : {}),
        },
      },
    )
    await until(`o servidor ${name}`, async () => (await fetch(url + '/health/ready')).ok, 120_000)
    say('servidor', name, 'pronto')
  }
  // The production server, from its own commit: it knows nothing of the conversation.
  const checkout = async (sha) => {
    const from = join(temp, 'antigo')
    if (!existsSync(join(from, 'apps/backend'))) {
      if (CI) sh(`git fetch --depth=1 origin ${sha}`)
      sh(`git worktree add --force --detach "${from}" ${sha}`)
    }
    sh('bun install --frozen-lockfile --ignore-scripts', from)
    sh('bun install --frozen-lockfile', join(from, 'apps/backend'))
    return from
  }

  const code = (email) =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter((l) => l.includes(email) && l.includes('auth.email_otp.dev_code'))
      .map((l) => /"sign_in_code"\s*:\s*"(\d{6})"/.exec(l)?.[1])
      .findLast(Boolean)
  const send = async (token, method, path, body) => {
    const r = await fetch(url + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token && { authorization: 'Bearer ' + token }),
      },
      body: body && JSON.stringify(body),
    })
    const text = await r.text()
    return { status: r.status, body: text ? JSON.parse(text) : null }
  }
  // A signed-in session of this person, as any of their apps would hold.
  const signIn = async (email) => {
    await send('', 'POST', '/auth/email/request-code', { email })
    await until('o codigo', () => code(email))
    const { token } = (
      await send('', 'POST', '/auth/email/verify-code', { email, code: code(email) })
    ).body
    const api = async (method, path, body) => {
      const r = await send(token, method, path, body)
      if (r.status >= 300)
        throw new Error(`${method} ${path} ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
      return r.body
    }
    return { api, ask: (method, path, body) => send(token, method, path, body) }
  }

  // One app of one person: its own profile, and with it its own computer.
  const openApp = async ({ key, email, port }) => {
    const own = join(casa, key)
    mkdirSync(join(own, 'lar'), { recursive: true })
    const env = {
      NUPHOS_API_URL: url,
      NUPHOS_E2E: '1',
      ATLAS_DEV_SUFFIX: 'prova-' + key,
      ATLAS_DEV_CDP_PORT: String(port),
      VITE_DEV_SERVER_URL: 'http://localhost:31901/',
      NUPHOS_CLI_CONFIG: join(own, 'cli.yaml'),
      ...(CI
        ? {}
        : { HOME: join(own, 'lar'), PATH: [process.env.AI_BIN, process.env.PATH].join(delimiter) }),
    }
    const electron = createRequire(join(desktop, 'package.json'))('electron')
    const app = spawnLogged(
      'aplicativo-' + key,
      electron,
      ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
      { cwd: desktop, env },
    )
    await until(
      'o aplicativo ' + key,
      async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok,
      180_000,
    )
    const { chromium } = createRequire(join(root, 'package.json'))('playwright-core')
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    const page = await until('a janela ' + key, () =>
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .find((p) => p.url().includes(':31901')),
    )
    page.setDefaultTimeout(20_000)
    await page.waitForLoadState('load')
    const mail = page.locator('input[type=email]')
    // A profile that was signed in before comes back signed in.
    await wait(6000)
    if (await mail.isVisible().catch(() => false)) {
      await page.evaluate(() => {
        localStorage.setItem('nuphos.locale', 'pt-BR')
        localStorage.setItem('atlas.theme', 'light')
      })
      await page.reload()
      await wait(3000)
      const old = code(email)
      await mail.fill(email)
      await page.keyboard.press('Enter')
      const field = page.locator('input[placeholder="000000"]')
      await field.waitFor()
      await until('o codigo novo', () => code(email) !== old)
      await field.fill(code(email))
      await wait(3000)
      for (const box of await page.getByRole('checkbox').all()) await box.check().catch(() => {})
      await page
        .getByRole('button', { name: 'Aceitar e continuar' })
        .click({ timeout: 5000 })
        .catch(() => say(key, 'sem aceite'))
      await wait(6000)
    }
    return { page, close: () => end(app) }
  }
  return { startServer, checkout, signIn, openApp, stop }
}
