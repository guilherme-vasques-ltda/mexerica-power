// Unsigned macOS packages of the CLI and of its local runtime, for one architecture, built from a
// fixed commit of main and checked on this disposable machine. Nothing is signed or published.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const BASE = 'ffccdfad65dbcf65f4e4d295e4412c47933c0302'
const ARCH = 'arm64'
const TRIPLE = ARCH === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin'
const TARGET = `darwin-${ARCH}`
const root = process.cwd()
const desktop = path.join(root, 'apps/desktop')
const cli = path.join(root, 'apps/cli')
const out = path.resolve(process.argv[process.argv.indexOf('--saida') + 1])
const lines = []
const began = Date.now()
const say = (line) => {
  const text = `[${Math.round((Date.now() - began) / 1000)}s] ${line}`

  console.log(text)
  lines.push(text)
  writeFileSync(path.join(out, 'resumo.txt'), `${lines.join('\n')}\n`)
}
const run = (command, args, cwd = root, env = process.env) =>
  execFileSync(command, args, { cwd, env, stdio: 'inherit' })
const read = (command, args, cwd = root) =>
  execFileSync(command, args, { cwd, encoding: 'utf8' }).trim()

// Read before the checkout below replaces this folder.
const signer = readFileSync(new URL('./assinar-cli-mac.sh', import.meta.url), 'utf8')

mkdirSync(out, { recursive: true })
run('git', ['fetch', '--depth', '1', 'origin', BASE])
run('git', ['sparse-checkout', 'disable'])
run('git', ['checkout', '--force', '--detach', BASE])
if (read('git', ['rev-parse', 'HEAD']) !== BASE) throw new Error('wrong commit')
say(`source ${BASE}, target ${TARGET}`)

run('rustup', ['toolchain', 'install', '1.94.0', '--profile', 'minimal', '--target', TRIPLE])
run('cargo', ['+1.94.0', 'build', '--release', '--locked', '--target', TRIPLE], cli)
const built = path.join(cli, 'target', TRIPLE, 'release')

run('tar', ['-czf', path.join(out, `cli-${TRIPLE}-unsigned.tar.gz`), '-C', built, 'mexerica', 'nuphos'])
say(`CLI built: ${read('file', ['-b', path.join(built, 'mexerica')])}`)

run('npm', ['install', '--global', 'pnpm@10.34.9', 'bun@1.4.5'])
// prepare.mjs --require stops without Go, which builds rtc-host.
run('brew', ['install', '--quiet', 'go'])
run('pnpm', ['install', '--frozen-lockfile', '--ignore-scripts'], desktop, {
  ...process.env,
  ELECTRON_SKIP_BINARY_DOWNLOAD: '1',
})
run('node', ['local-runtime/prepare.mjs', '--targets', TARGET, '--require'], desktop)
const bundle = path.join(desktop, 'build/local-runtime', TARGET)

run(
  'bun',
  [
    'build',
    'electron/main/local-runtime/cli-host.ts',
    '--target=node',
    '--format=esm',
    '--external',
    '@napi-rs/keyring',
    '--outfile',
    path.join(bundle, 'host.mjs'),
  ],
  desktop,
)
for (const helper of ['mac-screen-host', 'cua-permission', 'cua-driver', 'rtc-host', 'openab'])
  if (!existsSync(path.join(bundle, helper))) throw new Error(`missing ${helper}`)
  else say(`${helper}: ${read('file', ['-b', path.join(bundle, helper)])}`)
run('tar', ['-czf', path.join(out, `runtime-${TARGET}-unsigned.tar.gz`), '-C', bundle, '.'])
cpSync(path.join(bundle, 'manifest.json'), path.join(out, `manifest-${TARGET}.json`))
say('runtime packed')

// Checks run after the packages are written, so a failure here still leaves the logs.
let failed = false
const check = (name, command, args, wanted, env = process.env) => {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: 'utf8', env, timeout: 300_000 })
  const text = `${stdout ?? ''}${stderr ?? ''}${error ? String(error) : ''}`.trim()
  const ok = wanted(status, text)

  if (!ok) failed = true
  say(`${ok ? 'PASS' : 'FAIL'} ${name}: ${text.split('\n').slice(ok ? -3 : -15).join(' | ').slice(-1500)}`)
}
const version = read('sed', ['-n', 's/^version = "\\(.*\\)"$/\\1/p', path.join(cli, 'Cargo.toml')]).split('\n')[0]
const home = path.join(process.env.RUNNER_TEMP ?? out, 'casa')

mkdirSync(home, { recursive: true })
check('CLI runs', path.join(built, 'mexerica'), ['--version'], (s, t) => s === 0 && t.endsWith(version))
check('host loads', 'node', [path.join(bundle, 'host.mjs')], (s, t) => t.includes('NUPHOS_AGENT_HOME is not set'))
check('openab has the ACP gateway', 'node', [path.join(desktop, 'scripts/mexerica/openab-acp.mjs'), path.join(bundle, 'openab')], (s) => s === 0)
// The Intel installer runs translated on an arm64 runner: uname then answers x86_64.
const shell = process.arch === 'arm64' && ARCH === 'x64' ? ['arch', '-x86_64', '/bin/sh'] : ['/bin/sh']
{
  check(
    'install.sh installs the package',
    shell[0],
    [...shell.slice(1), path.join(cli, 'install.sh')],
    (s, t) => s === 0 && t.includes(`Installed mexerica ${version}`),
    { PATH: process.env.PATH, HOME: home, NUPHOS_ARCHIVE: path.join(out, `cli-${TRIPLE}-unsigned.tar.gz`), NUPHOS_VERSION: version },
  )
  check('the installed CLI runs', path.join(home, '.local/share/mexerica/bin/mexerica'), ['--version'], (s, t) => s === 0 && t.endsWith(version))
}

// Rehearsal of the signing script with a throwaway certificate made here. The signed copies are not kept.
const lab = path.join(process.env.RUNNER_TEMP ?? out, 'assinatura')

mkdirSync(path.join(lab, 'mac'), { recursive: true })
for (const name of [`cli-${TRIPLE}-unsigned.tar.gz`, `runtime-${TARGET}-unsigned.tar.gz`])
  cpSync(path.join(out, name), path.join(lab, 'mac', name))
writeFileSync(path.join(lab, 'assinar.sh'), signer)
writeFileSync(
  path.join(lab, 'ensaio.sh'),
  `set -euo pipefail
cd "$(dirname "$0")"
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=Ensaio de assinatura" -keyout k.pem -out c.pem \\
  -config <(printf '[req]\ndistinguished_name=d\nx509_extensions=e\n[d]\n[e]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n') 2>/dev/null
P=$(uuidgen)
/usr/bin/openssl pkcs12 -export -inkey k.pem -in c.pem -out c.p12 -passout "pass:$P"
security create-keychain -p "$P" ensaio.keychain-db
security unlock-keychain -p "$P" ensaio.keychain-db
security import c.p12 -k ensaio.keychain-db -P "$P" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple: -s -k "$P" ensaio.keychain-db >/dev/null
security list-keychains -d user -s ensaio.keychain-db login.keychain-db
sudo security add-trusted-cert -d -r trustRoot -p codeSign -k /Library/Keychains/System.keychain c.pem
export ENSAIO_IDENTIDADE=$(/usr/bin/openssl x509 -in c.pem -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')
export ENSAIO_ARQ=${ARCH}
bash assinar.sh "$PWD" "$1"
mkdir r && tar -xzf publicar/nuphos-agent-${TARGET}.tar.gz -C r
node "$2/scripts/mexerica/openab-acp.mjs" r/openab
r/cua-driver --version
echo ASSINATURA-ENSAIADA
`,
)
check('signing script rehearsal', 'bash', [path.join(lab, 'ensaio.sh'), version, desktop], (s, t) => s === 0 && t.includes('ASSINATURA-ENSAIADA'))
const sums = read('sh', ['-c', 'shasum -a 256 *.tar.gz'], out)

writeFileSync(path.join(out, 'SHA256SUMS.txt'), `${sums}\n`)
say(sums)
if (failed) process.exit(1)
