import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const mod = fileURLToPath(new URL('../../../electron/main/mexerica/skyberga/voice/quiet.ts', import.meta.url))
const { createQuiet } = await import(mod)
const osa = (s) => execFileSync('/usr/bin/osascript', ['-e', s]).toString().trim()
const vol = () => osa('output volume of (get volume settings)')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const reach = async (f, t0) => { while (!f(vol()) && Date.now() - t0 < 8000) await wait(20); return Date.now() - t0 }
const say = (...a) => console.log('[volume]', ...a)
setInterval(() => {}, 1000)
let bad = 0
const check = (name, ok, ...more) => { if (!ok) bad++; say(ok ? 'ok' : 'FALHOU', name, ...more) }
say('inicio', osa('get volume settings'))
osa('set volume output volume 60 without output muted')
const start = vol()
say('ajustado', start)
const q = createQuiet()
let t = Date.now(); q.set(true)
let ms = await reach((v) => Number(v) < Number(start), t); check('baixou', Number(vol()) < Number(start), vol(), ms + 'ms')
await wait(1500)
t = Date.now(); await q.over(); check('voltou', vol() === start, vol(), Date.now() - t + 'ms')
q.set(true); q.set(false); q.set(true); await wait(2500); check('rapido: baixo', Number(vol()) < Number(start), vol()); await q.over(); check('rapido: voltou', vol() === start, vol())
q.set(true); await wait(2000); check('aumentar', await q.setVolume('up')); check('aumentou a partir do volume da pessoa', Number(vol()) > Number(start), vol())
osa('set volume output volume 60')
osa('set volume with output muted'); q.set(true); await wait(1500); await q.over(); check('mudo continua mudo', osa('output muted of (get volume settings)') === 'true')
osa('set volume without output muted'); osa('set volume output volume 60')
for (const how of ['SIGKILL', 'SIGTERM']) {
  const app = spawn(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', `import { createQuiet } from ${JSON.stringify(mod)}; createQuiet().set(true); setInterval(() => {}, 1000)`], { stdio: 'inherit', detached: true })
  await wait(2500); const low = vol()
  t = Date.now(); process.kill(-app.pid, how); ms = await reach((v) => v === start, t); check('app morto ' + how, Number(low) < Number(start) && vol() === start, low, '->', vol(), ms + 'ms')
}
process.exit(bad ? 1 : 0)
