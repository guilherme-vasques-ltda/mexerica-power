// Ensaio descartável: monta as versões de teste com chaves geradas aqui. Nunca vai para a main.
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const old = join(root, '..', 'v183')
const out = process.env.PROVA ?? join(root, '..', 'prova')
const mac = process.platform === 'darwin'
const target = mac ? 'darwin-arm64' : 'win32-x64'
const run = (cmd, args, cwd) => {
  console.log('>', cmd, args.join(' '))
  execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: !mac, env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } })
}
const edit = (file, change) => {
  const before = readFileSync(file, 'utf8')
  const after = change(before)
  if (after === before) throw new Error('nothing changed in ' + file)
  writeFileSync(file, after)
}
const swap = (a, b) => (text) => text.replaceAll(a, b)
const pair = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  return { priv: privateKey.export({ type: 'pkcs8', format: 'pem' }), pub: publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('base64') }
}
const LEGACY = 'iN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw='
const API = 'https://api.mexerica.app'

mkdirSync(out, { recursive: true })
const keys = { antiga: pair(), nova: pair() }
writeFileSync(join(out, 'chaves.json'), JSON.stringify(keys))
if (!existsSync(old)) run('git', ['worktree', 'add', '--detach', old, 'desktop-v0.183.0'], root)

for (const tree of [old, root]) {
  const app = join(tree, 'apps/desktop')
  edit(join(app, 'electron/mexerica/release-signing.ts'), swap(LEGACY, keys.antiga.pub))
  edit(join(app, 'electron/main/mexerica/packaged-debug-guard.ts'), (t) => t.replace(/  'remote-debugging-port',\r?\n/, ''))
  for (const file of ['electron/api-endpoint.ts', 'electron/auth-session.ts', 'electron/preload-parts/boot-config.ts', 'src/app/accounts.ts', 'src/views/useLoginServer.ts'])
    edit(join(app, file), swap(API, 'http://127.0.0.1:39100'))
}
edit(join(old, 'apps/desktop/electron/mexerica/signed-update-feed.ts'), swap('https://download.mexerica.app', 'http://127.0.0.1:39200'))
edit(join(root, 'apps/desktop/electron/mexerica/desktop-update-channel.ts'), swap('https://download.mexerica.app', 'http://127.0.0.1:39200'))
edit(join(root, 'apps/desktop/electron/mexerica/desktop-feed-trust.json'), (t) => JSON.stringify({ ...JSON.parse(t), publicKey: keys.nova.pub }))

const digest = (file) => createHash('sha512').update(readFileSync(file)).digest('base64')
function build(tree, version, channel) {
  const app = join(tree, 'apps/desktop')
  edit(join(app, 'package.json'), (t) => {
    const pkg = JSON.parse(t)
    pkg.version = version
    pkg.build.publish.url = `http://127.0.0.1:39200/desktop/${channel}`
    if (mac) Object.assign(pkg.build.mac, { identity: null, notarize: false, hardenedRuntime: false })
    return JSON.stringify(pkg, null, 2) + '\n// '.slice(0, 1)
  })
  run('pnpm', ['exec', 'vite', 'build'], app)
  rmSync(join(app, 'release'), { recursive: true, force: true })
  run('pnpm', ['exec', 'electron-builder', ...(mac ? ['--mac', 'dir', '--arm64'] : ['--win', 'nsis:x64']), '--publish', 'never'], app)
  const dest = join(out, version)
  mkdirSync(dest, { recursive: true })
  if (!mac) {
    for (const name of readdirSync(join(app, 'release'))) if (/\.(exe|blockmap|yml)$/.test(name) && !/builder/.test(name)) cpSync(join(app, 'release', name), join(dest, name))
    return
  }
  const bundle = join(app, 'release/mac-arm64/Mexerica.app')
  writeFileSync(join(bundle, 'Contents/Resources/app-update.yml'), `provider: generic\nurl: http://127.0.0.1:39200/desktop/${channel}\nupdaterCacheDirName: mexerica-updater\n`)
  run('codesign', ['--force', '--deep', '--sign', 'Ensaio Mexerica', bundle], app)
  run('codesign', ['--verify', '--deep', '--strict', bundle], app)
  const zip = `Mexerica-${version}-arm64.zip`
  run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, join(dest, zip)], app)
  const sum = digest(join(dest, zip))
  writeFileSync(join(dest, 'latest-mac.yml'), `version: ${version}\nfiles:\n  - url: ${zip}\n    sha512: ${sum}\n    size: ${statSync(join(dest, zip)).size}\npath: ${zip}\nsha512: ${sum}\nreleaseDate: '2026-12-29T00:00:00.000Z'\n`)
}

for (const tree of [old, root]) run('pnpm', ['install', '--frozen-lockfile'], join(tree, 'apps/desktop'))
run('node', ['local-runtime/prepare.mjs', '--targets', target], join(root, 'apps/desktop'))
run('node', ['local-runtime/prepare.mjs', '--targets', target], join(old, 'apps/desktop'))
build(old, '0.183.0', 'stable')
for (const version of ['0.185.0', '0.185.1', '0.185.2']) build(root, version, 'releases')
console.log(readdirSync(out, { recursive: true }).join('\n'))
