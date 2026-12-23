import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
const O = process.env.LAB_OUT, wait = (ms) => new Promise((r) => setTimeout(r, ms))
const c = spawn(process.execPath, ['--experimental-strip-types', '--import', './lab/hooks.mjs', 'lab/lab.ts'], { stdio: ['pipe', 'pipe', 'inherit'] })
const w = new Map(); let n = 0, ready; const ok = new Promise((r) => (ready = r))
createInterface({ input: c.stdout }).on('line', (l) => { let m; try { m = JSON.parse(l) } catch { return console.log('raw', l.slice(0, 300)) } if (m.fatal || m.start) console.log(JSON.stringify(m).slice(0, 400)); if (m.ready) ready(); w.get(m.id)?.(m); w.delete(m.id) })
c.once('exit', (x) => { console.log('lab exit', x); process.exit(x ?? 1) })
const ask = (op, e = {}) => new Promise((r) => { const id = ++n; const t = setTimeout(() => r({ timeout: true }), 45000); w.set(id, (m) => { clearTimeout(t); r(m) }); c.stdin.write(JSON.stringify({ id, op, ...e }) + '\n') })
const p = (k, r) => console.log('CASO ' + k, JSON.stringify(r).slice(0, 700))
const html = (rows) => '<!doctype html><meta charset=utf-8><title>Pagina de ' + rows + ' linhas</title><table>' + Array.from({ length: rows }, (_, i) => '<tr><td><a href="#' + i + '">Item ' + i + '</a></td><td>texto da linha ' + i + '</td><td><button>Abrir ' + i + '</button></td></tr>').join('') + '</table>'
createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(html(Number(q.url.slice(1)) || 1)) }).listen(8099, '127.0.0.1')
const page = (rows) => 'http://127.0.0.1:8099/' + rows
mkdirSync('/tmp/pasta-cheia', { recursive: true }); for (let i = 0; i < 1500; i++) writeFileSync('/tmp/pasta-cheia/arquivo-' + i + '.txt', 'x')
writeFileSync('/tmp/longo.txt', Array.from({ length: 20000 }, (_, i) => 'linha ' + i).join('\n'))
const cases = [['TextEdit longo', ['-a', 'TextEdit', '/tmp/longo.txt']], ['Finder 1500', ['/tmp/pasta-cheia']]]
for (const app of ['Safari', 'Google Chrome']) for (const rows of [100, 1000, 3000]) cases.push([app + ' ' + rows, ['-a', app, page(rows)]])
await ok
for (const [name, args] of cases) {
  try { execFileSync('/usr/bin/open', args) } catch (e) { p(name, { open: String(e).slice(0, 200) }); continue }
  await wait(9000)
  const reads = []
  for (let i = 0; i < 6; i++) { const r = await ask('ax'); reads.push([r.readMs ?? null, r.nodes ?? null]); if (!r.nodes && i === 5) p(name + ' nula', { raw: r.raw, target: r.target }); await wait(300) }
  const keys = []
  for (let i = 0; i < 3; i++) { const r = await ask('tool', { tool: 'act', input: { action: 'keys', keys: 'down' } }); keys.push([r.outcome, r.ms]); await wait(300) }
  const s = await ask('state')
  p(name, { front: s.surface && [s.surface.appName, s.surface.windowTitle], reads, keys, st: s.snapshot?.state, pause: s.snapshot?.pauseReason, err: s.snapshot?.error, health: s.health, seen: s.seen?.filter((x) => x[2]).slice(-4) })
}
c.stdin.write('{"op":"quit"}\n')
