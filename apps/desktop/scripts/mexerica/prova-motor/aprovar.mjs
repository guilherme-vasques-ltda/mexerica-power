// Throwaway proof: builds the pages and runs the approval card with the real guard. No secret, no publishing.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)), root = process.cwd(), desktop = path.join(root, 'apps/desktop'), win = process.platform === 'win32'
const out = path.resolve(process.argv[process.argv.indexOf('--saida') + 1]), dir = path.join(process.env.RUNNER_TEMP, 'aprovar'); mkdirSync(out, { recursive: true }); mkdirSync(dir, { recursive: true })
const run = (c, a, cwd = root) => execFileSync(c, a, { cwd, stdio: 'inherit', shell: win, env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=8192' } })
run('git', ['sparse-checkout', 'disable'])
run('npm', ['install', '--global', 'pnpm@10.34.9']); run('pnpm', ['install', '--frozen-lockfile'], desktop)
run('pnpm', ['exec', 'vite', 'build'], desktop)
if (!win) {
  run('xcrun', ['swiftc', '-O', path.join(desktop, 'local-runtime/skyberga-guard.swift'), '-o', path.join(dir, 'guarda')])
  const ver = readFileSync(path.join(desktop, 'local-runtime/skyberga-guard.swift'), 'utf8').replace('        let counts = physical &&', () => `        do {
            let w = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []).filter { w in
                guard let b = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b) else { return false }
                return r.contains(input.location)
            }.map { "\\($0[kCGWindowOwnerName as String] ?? "?")#\\($0[kCGWindowNumber as String] ?? 0) pid=\\($0[kCGWindowOwnerPID as String] ?? 0) layer=\\($0[kCGWindowLayer as String] ?? 0) alpha=\\($0[kCGWindowAlpha as String] ?? 0)" }
            let line = "type=\\(type.rawValue) physical=\\(physical) phase=\\(phase) target=\\(input.getIntegerValueField(.eventTargetUnixProcessID)) owner=\\(owner) hud=\\(String(describing: hud)) at=\\(input.location) windows=\\(w)\\n"
            if let f = fopen("/tmp/guarda-ver.log", "a") { fputs(line, f); fclose(f) }
        }
        let counts = physical &&`)
  writeFileSync(path.join(dir, 'ver.swift'), ver); run('xcrun', ['swiftc', '-O', path.join(dir, 'ver.swift'), '-o', path.join(dir, 'guarda-ver')])
  run(path.join(dir, 'guarda'), ['--self-test']); console.log('SELF-TEST ok')
  run('xcrun', ['swiftc', '-O', path.join(here, 'guarda-antes.swift'), '-o', path.join(dir, 'guarda-antes')])
  run('xcrun', ['swiftc', path.join(here, 'mao.swift'), '-o', path.join(dir, 'mao')])
}
const req = createRequire(path.join(desktop, 'package.json')), vite = createRequire(req.resolve('vite'))
let esbuild; try { esbuild = req('esbuild') } catch { try { esbuild = vite('esbuild') } catch { run('npm', ['install', '--prefix', JSON.stringify(dir).slice(1, -1), 'esbuild@0.25.10']); esbuild = createRequire(path.join(dir, 'x.js'))('esbuild') } }
await esbuild.build({ entryPoints: [path.join(here, 'aprovar.ts')], bundle: true, platform: 'node', format: 'esm', external: ['electron'], outfile: path.join(dir, 'main.mjs'), banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } })
writeFileSync(path.join(dir, 'package.json'), '{"name":"prova-aprovar","main":"main.mjs"}')
writeFileSync(path.join(dir, 'cfg.json'), JSON.stringify({ DIST: desktop, BIN: dir, SAIDA: out }))
if (!existsSync(path.join(desktop, 'node_modules/electron/dist'))) run('node', ['node_modules/electron/install.js'], desktop)
const bin = path.join(desktop, 'node_modules/electron/dist', win ? 'electron.exe' : 'Electron.app/Contents/MacOS/Electron')
const r = spawnSync(bin, [dir], { encoding: 'utf8', timeout: 480000 })
const f = path.join(out, 'aprovar.txt')
console.log('commit ' + execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() + ' exit ' + r.status)
console.log('PROVA\n' + (existsSync(f) ? readFileSync(f, 'utf8') : 'sem arquivo')); if (existsSync('/tmp/guarda-ver.log')) console.log(readFileSync('/tmp/guarda-ver.log', 'utf8')); console.log((r.stderr ?? '').slice(-1500))
process.exit(r.status === 0 ? 0 : 1)
