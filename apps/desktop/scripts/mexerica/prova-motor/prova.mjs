// Disposable Mac: builds only the pages of the cut and tests how the Skyberga panel takes the keyboard. No secret, no publishing.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const here = path.dirname(fileURLToPath(import.meta.url)), root = process.cwd(), desktop = path.join(root, 'apps/desktop'), tmp = process.env.RUNNER_TEMP
const out = path.resolve(process.argv[process.argv.indexOf('--saida') + 1]); mkdirSync(out, { recursive: true })
const run = (c, a, cwd = root) => execFileSync(c, a, { cwd, stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=8192' } })
if (spawnSync('git', ['sparse-checkout', 'list']).status === 0) run('git', ['sparse-checkout', 'disable'])
run('npm', ['install', '--global', 'pnpm@10.34.9']); run('pnpm', ['install', '--frozen-lockfile'], desktop)
try { run('pnpm', ['exec', 'vite', 'build'], desktop) } catch { run('brew', ['install', '--quiet', 'go']); run('node', ['local-runtime/prepare.mjs', '--targets', 'darwin-arm64', '--require'], desktop); run('pnpm', ['exec', 'vite', 'build'], desktop) }
const swift = (n, code) => { writeFileSync(path.join(tmp, n + '.swift'), code); run('xcrun', ['swiftc', path.join(tmp, n + '.swift'), '-o', path.join(tmp, n)]); return path.join(tmp, n) }
const CLICA = swift('clica', `import CoreGraphics
import Foundation
let a = CommandLine.arguments, p = CGPoint(x: Double(a[1])!, y: Double(a[2])!)
func post(_ t: CGEventType, _ c: Int64) { let e = CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!; e.setIntegerValueField(.mouseEventClickState, value: c); e.post(tap: .cghidEventTap) }
post(.mouseMoved, 0); usleep(300_000); post(.leftMouseDown, 1); usleep(80_000); post(.leftMouseUp, 1); usleep(100_000)
`)
const TECLA = swift('tecla', `import CoreGraphics
import Foundation
let enter = CommandLine.arguments.count > 1, src = CGEventSource(stateID: .hidSystemState)
func key(_ k: CGKeyCode, _ down: Bool, _ f: CGEventFlags) { let e = CGEvent(keyboardEventSource: src, virtualKey: k, keyDown: down)!; e.flags = f; e.post(tap: .cghidEventTap); usleep(40_000) }
if enter { key(36, true, []); key(36, false, []) } else {
  key(59, true, .maskControl); key(56, true, [.maskControl, .maskShift]); key(49, true, [.maskControl, .maskShift]); key(49, false, [.maskControl, .maskShift]); key(56, false, .maskControl); key(59, false, [])
}
usleep(100_000)
`)
const NATIVO = swift('nativo', `import AppKit
let app = NSApplication.shared; app.setActivationPolicy(.regular)
class P: NSPanel { override var canBecomeKey: Bool { true } }
let p = P(contentRect: NSRect(x: 200, y: 200, width: 300, height: 200), styleMask: [.nonactivatingPanel, .titled], backing: .buffered, defer: false)
DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { p.orderFrontRegardless(); p.makeKeyAndOrderFront(nil)
  DispatchQueue.main.asyncAfter(deadline: .now() + 1) { print("painel nativo: janela-chave", p.isKeyWindow, "app ativo", app.isActive); exit(0) } }
app.run()
`)
const bundle = path.join(desktop, 'node_modules/electron/dist/Electron.app')
if (!existsSync(bundle)) run('node', ['node_modules/electron/install.js'], desktop)
let ok = true
const resumo = [`source ${execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()}`, spawnSync("sw_vers", [], { encoding: 'utf8' }).stdout]
spawnSync('open', ['-a', 'TextEdit']); spawnSync('sleep', ['3'])
resumo.push(spawnSync(NATIVO, { encoding: 'utf8', timeout: 20000 }).stdout)
for (const mode of ['terminal', 'finder']) {
  const dir = path.join(tmp, 'foco-' + mode); mkdirSync(dir, { recursive: true }); cpSync(path.join(here, 'foco.mjs'), path.join(dir, 'main.mjs'))
  writeFileSync(path.join(dir, 'package.json'), `{"name":"prova-foco-${mode}","main":"main.mjs"}`); writeFileSync(path.join(dir, 'cfg.json'), JSON.stringify({ DIST: desktop, CLICA, TECLA, SAIDA: out, ROTULO: mode }))
  const r = mode === 'finder' ? spawnSync('open', ['-n', '-W', '-a', bundle, '--args', dir], { encoding: 'utf8', timeout: 300000 }) : spawnSync(path.join(bundle, 'Contents/MacOS/Electron'), [dir], { encoding: 'utf8', timeout: 300000 })
  const f = path.join(out, `foco-${mode}.txt`), t = existsSync(f) ? readFileSync(f, 'utf8') : ''
  if (!/FIM/.test(t)) { ok = false; spawnSync('screencapture', ['-x', path.join(out, mode + '-tela.png')]) }
  resumo.push(`===== aberto pelo ${mode}`, t || (r.stdout + r.stderr).slice(-1500)); spawnSync('pkill', ['-f', 'prova-foco'])
}
writeFileSync(path.join(out, 'resumo.txt'), resumo.join('\n')); console.log(resumo.join('\n')); process.exit(ok ? 0 : 1)
