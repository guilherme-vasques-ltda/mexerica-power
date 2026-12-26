// Throwaway proof. No secret, no publishing.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { baixarMotor } from './motor.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), root = process.cwd(), desktop = path.join(root, 'apps/desktop')
const out = path.resolve(process.argv[process.argv.indexOf('--saida') + 1]), dir = path.join(process.env.RUNNER_TEMP, 'passos')
mkdirSync(out, { recursive: true }); mkdirSync(dir, { recursive: true })
const run = (c, a, cwd = root) => execFileSync(c, a, { cwd, stdio: 'inherit' })
run('git', ['sparse-checkout', 'disable'])
run('npm', ['install', '--global', 'pnpm@10.34.9']); run('pnpm', ['install', '--frozen-lockfile'], desktop)
const alvo = (process.arch === 'arm64' ? 'arm64' : 'x86_64') + '-apple-macosx14.0'
for (const [de, para] of [['computer-use-permission', 'cua-permission'], ['skyberga-guard', 'skyberga-guard'], ['skyberga-overlay', 'skyberga-overlay'], ['skyberga-executor', 'skyberga-executor']])
  run('xcrun', ['swiftc', '-O', '-target', alvo, path.join(desktop, 'local-runtime', de + '.swift'), '-o', path.join(dir, para)])
cpSync(baixarMotor(dir), path.join(dir, 'cua-driver'))
const req = createRequire(path.join(desktop, 'package.json')), vite = createRequire(req.resolve('vite'))
let esbuild; try { esbuild = req('esbuild') } catch { try { esbuild = vite('esbuild') } catch { run('npm', ['install', '--prefix', dir, 'esbuild@0.25.10']); esbuild = createRequire(path.join(dir, 'x.js'))('esbuild') } }
await esbuild.build({ entryPoints: [path.join(here, 'passos.ts')], bundle: true, platform: 'node', format: 'esm', external: ['electron'], outfile: path.join(dir, 'main.mjs'), banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } })
writeFileSync(path.join(dir, 'package.json'), '{"name":"prova-passos","main":"main.mjs"}')
writeFileSync(path.join(dir, 'cfg.json'), JSON.stringify({ BIN: dir, SAIDA: out }))
if (!existsSync(path.join(desktop, 'node_modules/electron/dist'))) run('node', ['node_modules/electron/install.js'], desktop)
const r = spawnSync(path.join(desktop, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), [dir], { encoding: 'utf8', timeout: 900000 })
const f = path.join(out, 'passos.txt')
console.log('PROVA commit ' + execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() + ' macOS ' + execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim() + ' exit ' + r.status)
console.log(existsSync(f) ? readFileSync(f, 'utf8') : 'sem arquivo'); console.log((r.stderr ?? '').slice(-2500))
process.exit(r.status === 0 && existsSync(f) && readFileSync(f, 'utf8').split('SAMPLE ').length===6 ? 0 : 1)
