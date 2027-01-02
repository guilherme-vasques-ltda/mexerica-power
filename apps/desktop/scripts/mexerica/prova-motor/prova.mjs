// Bench only, never merged: the guard of main against the one of the branch, driven as the app does.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'

const pasta = path.resolve(process.argv[process.argv.indexOf('--saida') + 1])
mkdirSync(pasta, { recursive: true })
let texto = ''
const diz = (linha) => { console.log(linha); texto += linha + '\n'; writeFileSync(path.join(pasta, 'prova.log'), texto) }
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const agora = () => Number(process.hrtime.bigint())
const aqui = import.meta.dirname
const bin = (nome) => path.join(pasta, nome)
for (const [nome, fonte] of [['campo', path.join(aqui, 'campo.swift')], ['antes', path.join(aqui, 'guard-antes.swift')], ['depois', path.resolve(aqui, '../../../local-runtime/skyberga-guard.swift')]]) {
  const r = spawnSync('swiftc', ['-O', fonte, '-o', bin(nome)], { encoding: 'utf8' })
  if (r.status) { diz(r.stderr.split('\n').filter((l) => l.includes('error')).join('\n')); process.exit(1) }
  diz(`ok compila ${nome}`)
}
// An app of its own, so macOS names it and its window is read as any other.
const dentro = path.join(pasta, 'Campo.app/Contents/MacOS')
mkdirSync(dentro, { recursive: true })
copyFileSync(bin('campo'), path.join(dentro, 'campo'))
writeFileSync(path.join(pasta, 'Campo.app/Contents/Info.plist'), '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>prova.campo</string><key>CFBundleName</key><string>Campo</string><key>CFBundleExecutable</key><string>campo</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>')
execFileSync('codesign', ['--force', '--sign', '-', path.join(pasta, 'Campo.app')])
const filhos = new Set()
function guarda(qual) {
  const p = spawn(bin(qual), ['/usr/bin/true'], { stdio: ['pipe', 'pipe', 'inherit'] })
  filhos.add(p)
  const vistos = []
  const esperando = new Map()
  let id = 0
  createInterface({ input: p.stdout }).on('line', (l) => {
    const m = { ...JSON.parse(l), quando: agora() }
    vistos.push(m)
    if (m.kind === 'ack') esperando.get(m.id)?.(m)
  })
  const manda = (m) => p.stdin.write(JSON.stringify(m) + '\n')
  // The new one only hears from main while an executor is armed, and none is here.
  const bate = qual === 'antes' ? setInterval(() => manda({ op: 'heartbeat' }), 150) : undefined
  let generation = 0
  return {
    p, vistos, manda,
    pede: (m) => new Promise((r) => { esperando.set(++id, r); manda({ ...m, id }) }),
    fase: (phase, live) => manda({ op: 'scope', sessionId: 's', generation: ++generation, phase, personStarted: true, live }),
    fecha: async () => { clearInterval(bate); const de = agora(); const fim = new Promise((r) => p.once('exit', r)); p.stdin.end(); await fim; filhos.delete(p); return (agora() - de) / 1e6 },
  }
}
const uso = (pid) => execFileSync(bin('campo'), ['uso', String(pid)], { encoding: 'utf8' }).split(' ').map(Number)
async function gasto(nome, qual, { live, mexe, fase = 'idle' }) {
  const g = guarda(qual)
  await espera(500); g.fase(fase, live); await espera(1500)
  const mao = mexe ? spawn(bin('campo'), ['mexe', '14']) : null
  await espera(1000)
  const a = uso(g.p.pid); await espera(10_000); const b = uso(g.p.pid)
  const s = (b[2] - a[2]) / 1e9
  diz(`ok gasto ${nome} ${qual}: ${((b[0] - a[0]) / s * 100).toFixed(3)}% de um nucleo, ${((b[1] - a[1]) / s).toFixed(0)} acordadas/s, toque ${g.vistos.find((m) => m.kind === 'health')?.tapActive}`)
  if (mao) await new Promise((r) => (mao.exitCode === null ? mao.once('exit', r) : r()))
  await g.fecha()
}
const campo = spawn(path.join(dentro, 'campo'), ['campo'], { stdio: ['pipe', 'pipe', 'inherit'] })
const falas = []
let proxima = null
createInterface({ input: campo.stdout }).on('line', (l) => (proxima ? (proxima(l), (proxima = null)) : falas.push(l)))
const ouve = () => new Promise((r) => (falas.length ? r(falas.shift()) : (proxima = r)))
const muda = async (on) => { const r = ouve(); campo.stdin.write(on ? '1\n' : '0\n'); return (await r).split(' ').map(Number) }
await ouve()
const resumo = (v) => { const o = [...v].sort((a, b) => a - b); return o.length ? `mediana ${o[o.length >> 1].toFixed(1)}, pior ${o.at(-1).toFixed(1)} ms` : 'nenhum' }

// A request that ends right after a key of the person: the helper still has to say that they let go.
for (const qual of ['antes', 'depois']) {
  const g = guarda(qual); await espera(500); let ocupou = 0, soltou = 0; const t = []
  for (let i = 0; i < 40; i++) {
    g.fase('observing', false); await espera(300); const n = g.vistos.length
    const tecla = spawn(bin('campo'), ['tecla']); const saiu = new Promise((r) => tecla.once('exit', r))
    while (!g.vistos.slice(n).some((m) => m.kind === 'health' && m.human) && agora() && tecla.exitCode === null) await espera(1)
    const viu = g.vistos.slice(n).find((m) => m.kind === 'health' && m.human); if (viu) ocupou++
    await espera(i * 5); g.fase('idle', false); await saiu; await espera(600)
    const h = g.vistos.findLast((m) => m.kind === 'health')
    if (viu && !h.human) { soltou++; t.push((h.quando - viu.quando) / 1e6) }
  }
  diz(`ok pedido acaba com a pessoa mexendo ${qual}: ocupou ${ocupou} de 40, avisou que soltou ${soltou}, ${resumo(t)}`)
  await g.fecha()
}

// Main goes silent with an executor armed: the helper has to end it by itself, also right after a rest.
for (const bate of [true, false]) {
  const g = guarda('depois'); await espera(500)
  let vivos = 0, mortos = 0, avisos = 0, armou = 0; const t = []
  for (let i = 1; i <= 20; i++) {
    if (g.vistos.findLast((m) => m.kind === 'health')?.tapActive === false) await g.pede({ op: 'recover' })
    g.manda({ op: 'scope', sessionId: 's', generation: 1000 + i, phase: 'idle', personStarted: true, live: false })
    await espera(900)
    g.manda({ op: 'scope', sessionId: 's', generation: 1000 + i, phase: 'acting', personStarted: true, live: false })
    const filho = spawn('/bin/sleep', ['20']); let fim = 0
    filho.once('exit', () => { fim = agora() })
    await espera(30)
    const de = agora(); const r = await g.pede({ op: 'arm', sessionId: 's', generation: 1000 + i, pid: filho.pid })
    if (r.ok) armou++
    const n = g.vistos.length; const pulso = bate ? setInterval(() => g.manda({ op: 'heartbeat' }), 150) : null
    await espera(1500); clearInterval(pulso)
    if (fim) { mortos++; t.push((fim - de) / 1e6) } else vivos++
    if (g.vistos.slice(n).some((m) => m.kind === 'event' && m.event.type === 'tapLost')) avisos++
    await g.pede({ op: 'revoke' }); filho.kill('SIGKILL')
  }
  diz(`ok principal ${bate ? 'falando' : 'calado'}: armou ${armou} de 20, executor vivo ${vivos}, encerrado ${mortos}, avisou ${avisos}, ${resumo(t)}`)
  await g.fecha()
}

for (const [nome, fase, live] of [['Live ligado', 'idle', true], ['pedido em curso', 'observing', false], ['parada', 'idle', false]])
  for (const qual of ['antes', 'depois']) {
    const g = guarda(qual); await espera(500)
    const t = []; let certo = 0, ligou = 0
    for (let i = 0; i < 20; i++) {
      g.fase(fase, live); await espera(120 + i * 3)
      const n = g.vistos.length; const [, on, quando] = await muda(true); ligou += on
      await espera(250)
      const e = g.vistos.slice(n).find((m) => m.kind === 'event' && m.event.type === 'secureInput')
      if (e) { certo++; t.push((e.quando - quando) / 1e6) }
      await muda(false); await espera(120)
    }
    diz(`ok senha ${nome} ${qual}: avisou ${certo} de 20 (campo ligou ${ligou}), ${resumo(t)}`)
    await g.fecha()
  }
{
  const g = guarda('depois'); await espera(500)
  let negou = 0, vezes = 0, ligou = 0, leitura = 0, semJanela = 0, livre = 0; const t = []
  for (let volta = 0; volta < 3; volta++) for (let d = 0; d <= 60; d += 5) {
    g.fase('idle', false); await espera(300)
    const [, on] = await muda(true); ligou += on; await espera(d)
    const de = agora(); const r = await g.pede({ op: 'live', on: true }); t.push((r.quando - de) / 1e6)
    vezes++; if (!r.ok && g.vistos.findLast((m) => m.kind === 'health')?.secureInput) negou++
    const lida = spawnSync(bin('depois'), ['--surface'], { encoding: 'utf8' }); if (lida.status) semJanela++; else if (JSON.parse(lida.stdout).secureInput) leitura++
    await muda(false); await espera(150)
    if ((await g.pede({ op: 'live', on: true })).ok) livre++
  }
  diz(`ok saida do repouso 0 a 60 ms: negou ${negou} de ${vezes} (campo ligou ${ligou}), leitura da janela disse senha ${leitura}, sem janela ${semJanela}, sem senha liberou ${livre}, resposta ${resumo(t)}`)
  await g.fecha()
}
for (const qual of ['antes', 'depois']) {
  const g = guarda(qual); await espera(500); const t = []; let certo = 0
  for (let i = 0; i < 20; i++) {
    g.fase('observing', false); await espera(300 + i * 3); const n = g.vistos.length
    const quando = Number(execFileSync(bin('campo'), ['tecla'], { encoding: 'utf8' }).split(' ')[1]); await espera(150)
    const e = g.vistos.slice(n).find((m) => m.kind === 'event' && m.event.type === 'takeover'); if (e) { certo++; t.push((e.quando - quando) / 1e6) }
  }
  diz(`ok parada por tecla ${qual}: ${certo} de 20, ${resumo(t)}`)
  g.fase('idle', false); await espera(400); const livres = []
  for (let i = 0; i < 20; i++) {
    const n = g.vistos.length; execFileSync(bin('campo'), ['tecla']); await espera(350)
    const h = g.vistos.slice(n).filter((m) => m.kind === 'health'); const a = h.find((m) => m.human), b = h.findLast((m) => !m.human)
    if (a && b) livres.push((b.quando - a.quando) / 1e6)
  }
  diz(`ok pessoa soltou, parada ${qual}: ${livres.length} de 20, ${resumo(livres)}`)
  diz(`ok fecha ${qual}: ${(await g.fecha()).toFixed(0)} ms`)
}
{
  // At rest nobody looks: a field that opened and closed leaves nothing behind, and the keys still count.
  const g = guarda('depois'); await espera(500); let limpo = 0, soube = 0, esc = 0; const fecha = []
  for (let i = 0; i < 20; i++) {
    g.fase('idle', false); await espera(200)
    await muda(true); await espera(60 + i * 5)
    const r = await g.pede({ op: 'live', on: false }); if (!r.ok) soube++
    const n = g.vistos.length; const [, , quando] = await muda(false); await espera(200)
    const h = g.vistos.slice(n).find((m) => m.kind === 'health' && !m.secureInput); if (h) { limpo++; fecha.push((h.quando - quando) / 1e6) }
    const k = g.vistos.length; execFileSync(bin('campo'), ['tecla']); await espera(250)
    if (g.vistos.slice(k).some((m) => m.kind === 'health' && m.human)) esc++
  }
  diz(`ok senha no repouso: soube ao perguntar ${soube} de 20, soube que fechou ${limpo} de 20 (${resumo(fecha)}), ouviu a tecla depois ${esc} de 20`)
  await g.fecha()
}
campo.stdin.end()
for (let r = 1; r <= 3; r++) {
  for (const qual of ['antes', 'depois']) await gasto(`(${r}) parada`, qual, { live: false })
  for (const qual of ['antes', 'depois']) await gasto(`(${r}) parada com mouse`, qual, { live: false, mexe: true })
  for (const qual of ['antes', 'depois']) await gasto(`(${r}) Live ligado`, qual, { live: true })
}
diz('saida 0')
process.exit(0)
