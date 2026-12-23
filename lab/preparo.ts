// The helper alone: killed while it teaches the name, with broken files, and with a password field.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
const R = process.env.LAB_ROOT + '/', exe = R + process.env.LAB_ASR, dir = process.env.HOME + '/Library/Caches/computer.mexerica.skyberga-asr'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const voice = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n').filter((l) => /^Eddy.*pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim())[0]!
const say = (t: string) => new Promise<void>((r) => spawn('/usr/bin/say', ['-v', voice, t]).once('exit', () => r()))
const files = () => existsSync(dir) ? readdirSync(dir).map((f) => f + ':' + statSync(dir + '/' + f).size).join(' ') : '(nada)'
function open() {
  const t0 = performance.now(), got: any[] = [], p = spawn(exe, [], { stdio: ['pipe', 'pipe', 'inherit'] })
  createInterface({ input: p.stdout! }).on('line', (l) => { const m = JSON.parse(l); if (m.type !== 'level') got.push([Math.round(performance.now() - t0), m.type, m.text ?? m.code ?? '']) })
  p.once('exit', (c, s) => got.push([Math.round(performance.now() - t0), 'saiu', String(c ?? s)])); p.stdin!.on('error', () => {})
  p.stdin!.write(JSON.stringify({ op: 'start', locale: 'pt-BR', continuous: true, ask: false, hints: ['Skyberga'] }) + '\n')
  return { p, got, ready: async () => { for (let i = 0; i < 100 && !got.some((g) => g[1] === 'ready' || g[1] === 'error'); i++) await wait(100) } }
}
async function use(name: string) {
  const a = open(); await a.ready(); await wait(300); await say('Iscaibérga, rola para baixo'); await wait(4500); a.p.kill('SIGKILL'); await wait(200)
  console.log('PREPARO ' + JSON.stringify({ name, arquivos: files(), pronto: a.got.find((g) => g[1] === 'ready')?.[0], finais: a.got.filter((g) => g[1] === 'final' || g[1] === 'error') }))
}
rmSync(dir, { recursive: true, force: true }); await use('do zero'); await use('ja preparado')
for (const ms of [30, 80, 150, 250, 400, 600, 800, 1000, 1300, 1700, 2200]) {
  rmSync(dir, { recursive: true, force: true }); const a = open(); await wait(ms); a.p.kill('SIGKILL'); await wait(150); console.log('MATOU ' + ms + ' ms, ficou ' + files() + ' ja pronto=' + a.got.some((g) => g[1] === 'ready')); await use('depois de matar em ' + ms)
}
for (const ms of [40, 200, 500, 900]) { for (let i = 0; i < 8; i++) { const a = open(); await wait(ms); a.p.kill('SIGKILL') } await use('8 mortes seguidas em ' + ms + ', sem limpar') }
for (const f of existsSync(dir) ? readdirSync(dir) : []) for (const how of ['metade', 'vazio', 'lixo']) {
  const x = dir + '/' + f; if (!existsSync(x) || !statSync(x).isFile()) { console.log('PULOU', f); continue }
  const keep = readFileSync(x); if (how === 'lixo') writeFileSync(x, Buffer.alloc(keep.length, 7)); else truncateSync(x, how === 'vazio' ? 0 : keep.length >> 1)
  await use(f + ' ' + how)
}
for (const [name, clean, at] of [['senha durante o preparo', true, 150], ['senha durante o preparo', true, 500], ['senha antes', false, -1]] as const) {
  if (clean) rmSync(dir, { recursive: true, force: true })
  let s; if (at < 0) { s = spawn(R + 'senha', ['6'], { stdio: 'inherit' }); await wait(800) }
  const a = open(); if (at >= 0) { await wait(at); s = spawn(R + 'senha', ['6'], { stdio: 'inherit' }) }
  await wait(7000); a.p.kill('SIGKILL'); await wait(300); console.log('SENHA ' + JSON.stringify({ name, at, got: a.got }))
}
process.exit(0)
