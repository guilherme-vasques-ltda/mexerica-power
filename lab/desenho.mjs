import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
const O = process.env.LAB_OUT, wait = (ms) => new Promise((r) => setTimeout(r, ms))
const c = spawn(process.execPath, ['--experimental-strip-types', '--import', './lab/hooks.mjs', 'lab/lab.ts'], { stdio: ['pipe', 'pipe', 'inherit'] })
const w = new Map(); let n = 0, ready; const ok = new Promise((r) => (ready = r))
createInterface({ input: c.stdout }).on('line', (l) => { let m; try { m = JSON.parse(l) } catch { return console.log('raw', l.slice(0, 300)) } if (m.fatal || m.start) console.log(JSON.stringify(m).slice(0, 400)); if (m.ready) ready(); w.get(m.id)?.(m); w.delete(m.id) })
c.once('exit', (x) => { console.log('lab exit', x); process.exit(x ?? 1) })
const ask = (op, e = {}) => new Promise((r) => { const id = ++n; const t = setTimeout(() => r({ timeout: true }), 45000); w.set(id, (m) => { clearTimeout(t); r(m) }); c.stdin.write(JSON.stringify({ id, op, ...e }) + '\n') })
const shot = (f) => { try { execFileSync('/usr/sbin/screencapture', ['-x', `${O}/${f}.png`]) } catch (e) { console.log('shot', String(e)) } }
const p = (k, r) => console.log('CASO ' + k, JSON.stringify(r).slice(0, 500))
await ok
p('app', await ask('tool', { tool: 'act', input: { action: 'open_app', app: 'TextEdit' } })); await wait(1500)
p('cmd+n', await ask('tool', { tool: 'act', input: { action: 'keys', keys: 'cmd+n' } })); await wait(1000)
p('texto', await ask('tool', { tool: 'act', input: { action: 'type', role: 'AXTextArea', text: 'Desenho livre' } })); await wait(1500)
const s = await ask('state'); p('estado', { st: s.snapshot?.state, health: s.health, surface: s.surface && [s.surface.appName, s.surface.windowTitle] })
shot('0-antes')
p('desenho', await ask('tool', { tool: 'draw', input: { shapes: [
  { shape: 'box', points: [80, 200, 380, 450] }, { shape: 'circle', points: [450, 200, 700, 450] }, { shape: 'line', points: [80, 520, 700, 520] },
  { shape: 'arrow', points: [850, 250, 720, 330], text: 'aqui' }, { shape: 'pen', points: [100, 650, 200, 600, 300, 700, 400, 600, 500, 700] }, { shape: 'text', points: [550, 650], text: 'Olá, São Paulo' } ] } }))
await wait(700); shot('1-desenhado'); await wait(16000); shot('2-sumiu')
p('depois', await ask('tool', { tool: 'act', input: { action: 'type', role: 'AXTextArea', text: ' ok' } }))
c.stdin.write('{"op":"quit"}\n')
