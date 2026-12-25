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
  const troca = (s, a, b) => { if (!s.includes(a)) throw new Error('sem ' + a); return s.replace(a, () => b) }
  let ver = readFileSync(path.join(desktop, 'local-runtime/skyberga-guard.swift'), 'utf8')
  ver = troca(ver, 'private final class SkybergaGuard {', 'func anota(_ s: String) { if let f = fopen("/tmp/guarda-ver.log", "a") { fputs("\\(Int(Date().timeIntervalSince1970 * 1000)) \\(s)\\n", f); fclose(f) } }\nprivate final class SkybergaGuard {')
  ver = troca(ver, '    func press(_ type: CGEventType, _ input: CGEvent, physical: Bool) {', '    func press(_ type: CGEventType, _ input: CGEvent, physical: Bool) {\n        if type == .leftMouseDown || type == .leftMouseUp { anota("tipo=\\(type.rawValue) fisico=\\(physical) fase=\\(phase) apertando=\\(pressing) em=\\(input.location) hud=\\(hud?.bounds as Any) janela=\\(hud?.windowId as Any) alvo=\\(input.getIntegerValueField(.eventTargetUnixProcessID)) sob=\\(input.getIntegerValueField(.mouseEventWindowUnderMousePointer)) recebe=\\(input.getIntegerValueField(.mouseEventWindowUnderMousePointerThatCanHandleThisEvent))") }')
  ver = troca(ver, '        // Verify the live topmost window.', '        anota("lista=" + windows.prefix(4).map { "\\($0[kCGWindowOwnerName as String] as Any)/\\($0[kCGWindowAlpha as String] as Any)/\\($0[kCGWindowNumber as String] as Any)/\\($0[kCGWindowOwnerPID as String] as Any)/\\($0[kCGWindowLayer as String] as Any)/\\($0[kCGWindowBounds as String] as Any)" }.joined(separator: " ").replacingOccurrences(of: "\\n", with: ""))\n        // Verify the live topmost window.')
  ver = troca(ver, '            send(scope.fields.merging(["kind": "press"])', '            anota("aviso enviado"); send(scope.fields.merging(["kind": "press"])')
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
const r = spawnSync(bin, [dir], { encoding: 'utf8', timeout: 1500000 })
const f = path.join(out, 'aprovar.txt')
console.log('commit ' + execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() + ' exit ' + r.status)
console.log('PROVA\n' + (existsSync(f) ? readFileSync(f, 'utf8') : 'sem arquivo')); if (existsSync('/tmp/guarda-ver.log')) console.log(readFileSync('/tmp/guarda-ver.log', 'utf8')); console.log((r.stderr ?? '').slice(-1500))
process.exit(r.status === 0 ? 0 : 1)
