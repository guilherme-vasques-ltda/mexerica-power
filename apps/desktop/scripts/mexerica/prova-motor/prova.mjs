// Disposable machine: builds the 0.180.0 cut without a certificate, installs it, and clicks Decline twice
// on the panel page that ships inside the installed app. Then the same with the card of the old cut, as
// the control. Uses no secret, signs with no certificate and publishes nothing.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const OLD = '843aa3391c7678d1dff3634f7053a358b2dc1848', CARD = 'apps/desktop/src/mexerica/skyberga/ApprovalCard.tsx'
const win = process.platform === 'win32', mac = process.platform === 'darwin'
const here = path.dirname(fileURLToPath(import.meta.url)), root = process.cwd(), desktop = path.join(root, 'apps/desktop'), release = path.join(desktop, 'release'), tmp = process.env.RUNNER_TEMP
const out = path.resolve(process.argv[process.argv.indexOf('--saida') + 1]); mkdirSync(out, { recursive: true })
const began = Date.now(), lines = []; let failed = false
const say = (...a) => { const t = `[${Math.round((Date.now() - began) / 1000)}s] ${a.join(' ')}`; console.log(t); lines.push(t); writeFileSync(path.join(out, 'resumo.txt'), lines.join('\n') + '\n') }
const check = (n, ok, d = '') => { if (!ok) failed = true; say(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? `: ${d}` : ''}`) }
const run = (c, a, cwd = root) => execFileSync(c, a, { cwd, stdio: 'inherit', shell: win, env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false', NODE_OPTIONS: '--max-old-space-size=8192' } })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
say(`source ${execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()} on ${process.platform} ${process.arch}`)
run('git', ['config', 'core.longpaths', 'true'])
if (spawnSync('git', ['sparse-checkout', 'list']).status === 0) run('git', ['sparse-checkout', 'disable'])
run('git', ['fetch', '--quiet', '--depth', '1', 'origin', OLD])
if (!process.env.PRONTO) {
  run('npm', ['install', '--global', 'pnpm@10.34.9'])
  if (mac) run('brew', ['install', '--quiet', 'go'])
  run('pnpm', ['install', '--frozen-lockfile'], desktop)
  run('node', ['local-runtime/prepare.mjs', '--targets', win ? 'win32-x64' : mac ? 'darwin-arm64' : 'linux-x64', '--require'], desktop)
}
const drv = path.join(tmp, 'drv'); mkdirSync(drv, { recursive: true }); run('npm', ['init', '-y'], drv); run('npm', ['install', '--silent', 'playwright-core@1.65.0'], drv)

// One system click tool: x y times gap.
const CLICA = path.join(tmp, win ? 'clica.ps1' : 'clica')
if (mac) {
  writeFileSync(path.join(tmp, 'clica.swift'), `import CoreGraphics
import Foundation
import ApplicationServices
let a = CommandLine.arguments, p = CGPoint(x: Double(a[1])!, y: Double(a[2])!), n = Int(a[3])!, gap = Int(a[4])!
if a.count > 5 { print("trusted", AXIsProcessTrusted()) }
func post(_ t: CGEventType, _ c: Int64) { let e = CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!; e.setIntegerValueField(.mouseEventClickState, value: c); e.post(tap: .cghidEventTap) }
post(.mouseMoved, 0); usleep(300_000)
for i in 0..<n { let c = Int64(gap < 500 ? i + 1 : 1); post(.leftMouseDown, c); usleep(80_000); post(.leftMouseUp, c); if i < n - 1 { usleep(UInt32(gap) * 1000) } }
usleep(100_000)
`)
  run('xcrun', ['swiftc', path.join(tmp, 'clica.swift'), '-o', CLICA])
} else if (win)
  writeFileSync(CLICA, `param([int]$x,[int]$y,[int]$n,[int]$gap)
Add-Type @"
using System; using System.Runtime.InteropServices;
public class M { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,int x,int y,uint d,UIntPtr e); }
"@
[M]::SetCursorPos($x,$y) | Out-Null; [M]::mouse_event(1,1,0,0,[UIntPtr]::Zero); [M]::mouse_event(1,-1,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 300; [M]::SetCursorPos($x,$y) | Out-Null
for($i=0;$i -lt $n;$i++){ [M]::mouse_event(2,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 80; [M]::mouse_event(4,0,0,0,[UIntPtr]::Zero); if($i -lt $n-1){ Start-Sleep -Milliseconds $gap } }
Start-Sleep -Milliseconds 100
`)
const clica = (x, y, n = 1, gap = 0) => {
  x = Math.round(x); y = Math.round(y)
  const r = win ? spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', CLICA, x, y, n, gap].map(String), { encoding: 'utf8' })
    : mac ? spawnSync(CLICA, [x, y, n, gap, 'v'].map(String), { encoding: 'utf8' })
    : spawnSync('bash', ['-c', `xdotool mousemove ${x} ${y}; sleep 0.3; for i in $(seq ${n}); do xdotool mousedown 1; sleep 0.08; xdotool mouseup 1; [ $i = ${n} ] || sleep ${gap / 1000}; done; sleep 0.1`], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`click tool: ${r.stderr || r.error}`)
  return r.stdout.trim()
}

function build(label) {
  rmSync(release, { recursive: true, force: true })
  run('pnpm', ['exec', 'vite', 'build'], desktop)
  const control = label !== 'corte'
  run('pnpm', ['exec', 'electron-builder', ...(win ? ['--win', control ? 'dir' : 'nsis:x64', ...(control ? ['--x64'] : [])] : mac ? ['--mac', ...(control ? ['dir'] : ['dmg']), '--arm64', '--config.mac.identity=-', '--config.mac.hardenedRuntime=false', '--config.mac.notarize=false'] : ['--linux', 'dir', '--x64']), '--publish', 'never'], desktop)
  if (win) {
    if (control) return path.join(release, 'win-unpacked/Mexerica.exe')
    const setup = path.join(release, readdirSync(release).find((n) => /^Mexerica-0\.180\.0-x64\.exe$/.test(n)))
    say('installer sha256', sha(setup)); check('installer ran', spawnSync(setup, ['/S']).status === 0)
    return path.join(process.env.LOCALAPPDATA, 'Programs/Mexerica/Mexerica.exe')
  }
  if (mac) {
    const app = '/Applications/Mexerica.app'; rmSync(app, { recursive: true, force: true })
    if (control) run('ditto', [path.join(release, 'mac-arm64/Mexerica.app'), app])
    else {
      const dmg = path.join(release, readdirSync(release).find((n) => /^Mexerica-0\.180\.0-arm64\.dmg$/.test(n))), at = path.join(tmp, 'dmg')
      say('dmg sha256', sha(dmg)); run('hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-mountpoint', at]); run('ditto', [path.join(at, 'Mexerica.app'), app]); run('hdiutil', ['detach', at])
    }
    return app + '/Contents/MacOS/Mexerica'
  }
  const dir = path.join(release, 'linux-unpacked')
  return path.join(dir, readdirSync(dir).find((n) => /^(mexerica|k8s-gui|nuphos)$/i.test(n)))
}
const asarOf = (exe) => path.join(path.dirname(exe), mac ? '../Resources/app.asar' : 'resources/app.asar')
const { isolatedEnvironment } = await import(new URL('../smoke-cdp.mjs', import.meta.url))
const { chromium } = createRequire(drv + path.sep)('playwright-core')
const langs = [...new Set([...readFileSync(path.join(desktop, 'src/i18n/languages.ts'), 'utf8').matchAll(/code: '([\w-]+)'/g)].map((m) => m[1]))]

async function app(label, exe) {
  say(`${label}: app.asar`, sha(asarOf(exe)))
  const home = path.join(tmp, `mexerica-smoke-${label}`); mkdirSync(home, { recursive: true })
  const { env, profile } = await isolatedEnvironment(realpathSync(home), process.env, process.platform)
  // The panel's own switch: with it off this window has no real bridge, and the made-up one takes its place.
  Object.assign(env, { MEXERICA_API_URL: 'http://localhost:3900', MEXERICA_SKYBERGA_ENABLED: '0' })
  if (mac) {
    mkdirSync(path.join(env.HOME, 'Library/Keychains'), { recursive: true }); mkdirSync(path.join(env.HOME, 'Library/Preferences'), { recursive: true })
    const kc = path.join(env.HOME, 'Library/Keychains/login.keychain-db')
    for (const a of [['create-keychain', '-p', '', kc], ['list-keychains', '-d', 'user', '-s', kc], ['default-keychain', '-d', 'user', '-s', kc], ['unlock-keychain', '-p', '', kc], ['set-keychain-settings', kc]]) spawnSync('security', a, { env })
  }
  const port = label === 'corte' ? 9301 : 9302, log = openSync(path.join(out, `${label}.log`), 'w')
  const child = spawn(exe, [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, ...(win || mac ? [] : ['--no-sandbox'])], { stdio: ['ignore', log, log], env })
  try {
    // Part 2 goes first, before any test driver is attached: the system's own clicks on the installed window.
    let target
    for (let i = 0; i < 120 && !target; i++) { await wait(1000); target = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page' && t.url.startsWith('app://')), () => null) }
    if (!target) throw new Error('no page')
    await wait(6000)
    const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
    let id = 0; const waiting = new Map()
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id) } }
    const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
    const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
    await send('Page.enable')
    const added = await send('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(path.join(here, 'ponte.js'), 'utf8') })
    const abre = async (lang) => {
      await ev(`localStorage.setItem('nuphos.locale', '${lang}'); localStorage.setItem('prova.chain', '0'); localStorage.setItem('prova.estado', 'awaiting_approval')`)
      await send('Page.navigate', { url: 'about:blank' }); await wait(150); await send('Page.navigate', { url: 'app://./local-runtime/skyberga-hud.html' })
      for (let i = 0; i < 60; i++) { await wait(200); if (await ev(`!!document.querySelector('[role="group"][data-focused]')`)) break }
      await wait(800); await ev(`window.seen = []; for (const t of ['mousemove', 'mousedown']) addEventListener(t, (e) => window.seen.push([t, e.screenX - e.clientX, e.screenY - e.clientY]), true); 1`)
    }
    if (mac) spawnSync('osascript', ['-e', `tell application "System Events" to set frontmost of (first process whose unix id is ${child.pid}) to true`])
    await abre('pt-BR')
    const w = await ev('({ x: screenX, y: screenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, sx: screen.width, sy: screen.height })')
    const px = w.x + 200, py = w.y + Math.min(w.h - 60, 60)
    clica(px, py); await wait(500); let seen = await ev(`window.seen.filter((s) => s[0] === 'mousedown').at(-1) ?? null`)
    if (!seen) { clica(px, py); await wait(500); seen = await ev(`window.seen.filter((s) => s[0] === 'mousedown').at(-1) ?? null`) }
    say(`${label}: window ${JSON.stringify(w)} origin ${JSON.stringify(seen)} events ${await ev('window.seen.length')}`)
    const r2 = { tentativas: 0, segundoCliqueAprovou: 0, recusou: 0, onde: [] }
    if (!seen) check(`${label}: the system click reaches the window`, false)
    else for (const lang of ['pt-BR', 'en', 'de']) for (const part of [0.05, 0.3, 0.5, 0.95]) for (const gap of [120, 800]) {
      await abre(lang)
      const b = await ev(`(() => { const r = document.querySelectorAll('[role="group"][data-focused] button')[1].getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })()`)
      clica((seen[1] + b.x + b.w * part) * (win ? w.dpr : 1), (seen[2] + b.y + b.h / 2) * (win ? w.dpr : 1), 2, gap); await wait(300)
      const got = await ev('window.asked'); r2.tentativas++
      if (got.includes('approve')) { r2.segundoCliqueAprovou++; r2.onde.push(`${lang}/${part}/${gap}`) } if (got.join() === 'deny') r2.recusou++
    }
    say(`${label}: MOUSE DO SISTEMA`, JSON.stringify(r2))
    if (mac) spawnSync('screencapture', ['-x', `${out}/${label}-tela.png`])
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: added.result?.identifier }); ws.close()
    let browser, page
    for (let i = 0; i < 90 && !browser; i++) { await wait(1000); browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null) }
    if (!browser) throw new Error('no devtools')
    for (let i = 0; i < 90 && !page; i++) { page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('app://')); await wait(500) }
    page.setDefaultTimeout(30000)
    await wait(6000)
    say(`${label}: version ${await page.evaluate(() => navigator.userAgent.match(/Mexerica\/\S+|Electron\/\S+/g)?.join(' '))}`)
    await page.screenshot({ path: `${out}/${label}-app.png` }).catch(() => {})
    await page.addInitScript({ path: path.join(here, 'ponte.js') })
    page.on('pageerror', (e) => say('pageerror', e.message.slice(0, 200)))
    const card = page.locator('[role="group"][data-focused]'), btn = (n) => card.locator('button').nth(n)
    const asked = () => page.evaluate(() => window.asked)
    const open = async (lang, chain = '0') => {
      await page.evaluate(([l, c]) => { localStorage.setItem('nuphos.locale', l); localStorage.setItem('prova.chain', c); localStorage.setItem('prova.estado', 'awaiting_approval') }, [lang, chain])
      await page.goto('app://./local-runtime/skyberga-hud.html'); await card.waitFor(); await page.evaluate(() => document.fonts.ready); await wait(700)
    }
    await open('pt-BR')
    say(`${label}: page ${page.url()} buttons`, JSON.stringify(await card.locator('button').allInnerTexts()))
    await page.screenshot({ path: `${out}/${label}-cartao.png` })
    // Part 1: every language, the browser's own mouse input.
    const r1 = { tentativas: 0, segundoCliqueAprovou: 0, primeiroCliqueRecusou: 0, foraDoLugar: 0 }
    for (const lang of label === 'corte' ? langs : ['pt-BR', 'en', 'de', 'ur']) {
      await open(lang)
      const shape = async () => JSON.stringify([await card.boundingBox(), await btn(0).boundingBox(), await btn(1).boundingBox()]), before = await shape()
      await card.evaluate((n) => n.focus()); await wait(250); if ((await shape()) !== before) r1.foraDoLugar++
      for (const part of [0.05, 0.5, 0.95]) {
        await open(lang); const b = await btn(1).boundingBox(), x = b.x + b.width * part, y = b.y + b.height / 2
        await page.mouse.click(x, y, { delay: 80 }); const one = (await asked()).join(); await wait(150); await page.mouse.click(x, y, { delay: 80, clickCount: 2 })
        const two = await asked(); r1.tentativas++; if (one === 'deny') r1.primeiroCliqueRecusou++; if (two.includes('approve')) r1.segundoCliqueAprovou++
      }
    }
    say(`${label}: MOUSE DO NAVEGADOR`, JSON.stringify(r1))
    if (label === 'corte') {
      // What the panel says while it acts, in every language.
      const said = {}
      for (const lang of langs) {
        await page.evaluate((l) => { localStorage.setItem('nuphos.locale', l); localStorage.setItem('prova.estado', 'acting') }, lang)
        await page.goto('app://./local-runtime/skyberga-hud.html'); await page.locator('[data-state="acting"]').waitFor(); await wait(400)
        said[lang] = (await page.locator('[data-state="acting"]').innerText()).split('\n').map((l) => l.trim()).filter(Boolean)
        if (['pt-BR', 'en', 'ur'].includes(lang)) await page.screenshot({ path: `${out}/agir-${lang}.png` })
      }
      writeFileSync(path.join(out, 'agir.json'), JSON.stringify(said, null, 1)); say('AGIR', String(Object.keys(said).length), 'idiomas; pt-BR:', JSON.stringify(said['pt-BR']))
    }
    // Part 3: another request right after the first is declined.
    const r3 = {}
    for (const ms of [0, 200, 900]) {
      await open('pt-BR', '1'); await card.evaluate((n) => n.focus()); await page.keyboard.press('Escape')
      await page.waitForFunction(() => window.chained === 'ticket-second'); await card.waitFor(); if (ms) await wait(ms); await btn(0).click({ timeout: 3000 }); r3[ms] = await asked()
    }
    say(`${label}: PEDIDO NOVO, Aprovar após ms`, JSON.stringify(r3))
    if (label === 'corte') {
      check('browser mouse: the second click never approves', r1.segundoCliqueAprovou === 0 && r1.primeiroCliqueRecusou === r1.tentativas && r1.foraDoLugar === 0)
      check('system mouse: the second click never approves', r2.segundoCliqueAprovou === 0 && r2.tentativas > 0 && r2.recusou === r2.tentativas)
      check('a new request is not approved by a click on its way', !r3[0].includes('approve') && r3[900].includes('approve'))
    } else check('control: the old card approves on the second click', r1.segundoCliqueAprovou > 0 && r2.segundoCliqueAprovou > 0)
  } finally { child.kill('SIGKILL'); if (win) spawnSync('taskkill', ['/F', '/IM', 'Mexerica.exe']); await wait(3000) }
}
async function painel(label, exe) {
  // The panel's own window, only on the Mac: the class of the source, the page and the preload of the package.
  const dir = path.join(tmp, `painel-${label}`); mkdirSync(dir, { recursive: true }); cpSync(path.join(here, 'painel.mjs'), path.join(dir, 'main.mjs')); writeFileSync(path.join(dir, 'package.json'), '{"name":"prova-painel","main":"main.mjs"}')
  const bin = path.join(desktop, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
  if (!existsSync(bin)) run('node', ['node_modules/electron/install.js'], desktop)
  const r = spawnSync(bin, [dir], { encoding: 'utf8', timeout: 600000, env: { ...process.env, ASAR: realpathSync(asarOf(exe)), CLICA, SAIDA: out, ROTULO: label, IDIOMAS: 'pt-BR,en,de' } })
  const file = path.join(out, `painel-${label}.txt`), text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  say(`${label}: PAINEL REAL\n${text || (r.stdout + r.stderr).slice(-1500)}`)
  if (label === 'corte') check('real panel window: the second click never asks to approve', /"segundoCliquePediuAprovar":0/.test(text) && /FIM/.test(text))
}
const attempt = async (n, f) => { try { await f() } catch (e) { check(n, false, String(e.stack ?? e).slice(0, 500)) } }
const soControle = existsSync(path.join(here, 'so-controle'))
if (!soControle) { const exe = build('corte'); await attempt('app', () => app('corte', exe)); if (mac) await attempt('panel', () => painel('corte', exe)) }
else {
  run('git', ['checkout', 'FETCH_HEAD', '--', CARD]); const exe = build('controle'); await attempt('control app', () => app('controle', exe)); if (mac) await attempt('control panel', () => painel('controle', exe)) }
say(failed ? 'DONE WITH FAILURES' : 'DONE'); process.exit(failed ? 1 : 0)
