// THROWAWAY: how often Live looks at the front window, what each look costs, and how long a press
// of Pause waits for the process that is doing the looking. The Live code and the helper are real;
// the provider, the microphone and the button are simulated.
import { execFileSync, fork, spawn, spawnSync } from 'node:child_process'
import { registerHooks } from 'node:module'
import { createInterface } from 'node:readline'
import path from 'node:path'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const RAIZ = fileURLToPath(new URL('../../../../../', import.meta.url))
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

if (process.argv[2] === 'botao') {
  // Another process, as the window with the button is.
  setInterval(() => process.send({ apertou: Date.now() }), 37)
} else if (process.argv[2] === 'olheiro') {
  const [, , , guarda, app] = process.argv
  for (;;) { const r = spawnSync(guarda, ['--surface', '--pages', 'Chrome'], { encoding: 'utf8' }); if (r.stdout.includes(`"${app}"`)) { process.stdout.write(`${Date.now()}\n`); break } }
} else if (process.argv[2] === 'mic') {
  // The microphone helper, one line per packet at the microphone's own pace.
  const passo = Number(process.argv[3]); const inicio = performance.now(); let n = 0
  setInterval(() => { while (n * passo < performance.now() - inicio) { n++; process.stdout.write(`${Date.now()}\n`) } }, 4)
} else {
  registerHooks({
    resolve: (nome, contexto, seguir) =>
      nome === 'electron'
        ? { url: 'data:text/javascript,export const screen={};export default {}', shortCircuit: true }
        : seguir(nome, contexto),
  })
  const pasta = process.argv[2]
  const guarda = path.join(pasta, 'skyberga-guard')
  const fonte = path.join(RAIZ, 'apps/desktop/local-runtime/skyberga-guard.swift')
  execFileSync('xcrun', ['swiftc', '-O', '-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macosx14.0`, fonte, '-o', guarda], { stdio: 'inherit' })
  const de = (f) => import(new URL(`../../../electron/main/${f}`, import.meta.url).href)
  const { readSurface, watchSurface } = await de('mexerica/skyberga/driver.ts')
  const { createLiveController } = await de('skyberga/live/live-controller.ts')
  const p = (v, q) => { const o = [...v].sort((a, b) => a - b); return o.length ? +o[Math.min(o.length - 1, Math.floor(o.length * q))].toFixed(1) : null }
  const resumo = (v) => ({ n: v.length, p50: p(v, 0.5), p95: p(v, 0.95), max: p(v, 1) })
  const vigia = watchSurface(guarda)
  const ensaio = async (nome, { leituras, pacoteMs, tocar, segundos = 12, vigiar }) => {
    let diretas = 0; let memoria = 0
    const tempos = []; let achou = 0; const atrasos = []; let entrada; let provedor; let cheques = 0
    const olhar = () => { const t = performance.now(); diretas++; const r = readSurface(guarda, undefined, true); tempos.push(performance.now() - t); if (r) achou++ }
    const grant = { sessionId: 'p', generation: 1, userId: 'u', deviceId: 'd', conversationId: 'c', mode: 'show' }
    const live = createLiveController({
      grant: () => grant,
      blocked: () => { cheques++; if (vigiar) { const t = performance.now(); if (vigia.read()) memoria++; const d = performance.now() - t; if (d > 5) tempos.push(d) } for (let i = 0; i < leituras; i++) olhar(); return null },
      connect: async (_, __, e) => ((provedor = e), { audio: () => true, frame: () => true, mute() {}, interrupt() {}, close() {} }),
      openAudio: async (_, e) => ((entrada = e), { play: () => true, async interrupt() {}, mute() {}, close() {} }),
      capture: async () => { if (vigiar) for (let i = 0; i < 4; i++) olhar(); await espera(40); if (vigiar) for (let i = 0; i < 2; i++) olhar(); return null },
      tool: async () => ({ ok: false, reason: 'failed' }),
      cancelTools() {},
    })
    live.sync({ sessionId: 'p', generation: 1 })
    const r = await live.command({ sessionId: 'p', generation: 1, type: 'startLive', config: { provider: 'gemini_live', credentialSource: 'byok', voiceEnabled: true, videoEnabled: true, maxFps: 1 } })
    if (!r.ok) throw new Error(JSON.stringify(r))
    tempos.length = 0; achou = 0; cheques = 0
    const botao = fork(fileURLToPath(import.meta.url), ['botao'])
    botao.on('message', (m) => atrasos.push(Date.now() - m.apertou))
    const inicio = performance.now(); let enviados = 0; const atrasoVoz = []
    const mic = spawn(process.execPath, [fileURLToPath(import.meta.url), 'mic', String(pacoteMs)], { stdio: ['ignore', 'pipe', 'inherit'] })
    createInterface({ input: mic.stdout }).on('line', (t) => { atrasoVoz.push(Date.now() - Number(t)); enviados++; entrada.audio(new Uint8Array(640)); if (tocar) provedor.audio(new Uint8Array(960)) })
    await espera(segundos * 1000)
    const duracao = (performance.now() - inicio) / 1000
    mic.kill(); botao.kill(); live.dispose()
    console.log(JSON.stringify({ caso: nome, memoria, diretas, segundos: +duracao.toFixed(1), chequesPorSegundo: +(cheques / duracao).toFixed(1), consultasPorSegundo: +(tempos.length / duracao).toFixed(1), achouJanela: `${achou}/${tempos.length}`, consultaMs: resumo(tempos), processoPresoPorCento: Math.round(tempos.reduce((a, b) => a + b, 0) / duracao / 10), pacotesTratados: `${enviados}/${Math.floor((segundos * 1000) / pacoteMs)}`, atrasoDaVozMs: resumo(atrasoVoz), atrasoDoPausarMs: resumo(atrasos) }))
  }
  const sonda = path.join(pasta, 'sonda')
  execFileSync('xcrun', ['swiftc', fileURLToPath(new URL('sonda.swift', import.meta.url)), '-o', sonda], { stdio: 'inherit' })
  for (const app of ['Google Chrome', 'TextEdit']) {
    if (app === 'TextEdit') spawnSync('open', ['-a', app, fonte], { timeout: 20_000 })
    else spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--no-first-run', '--no-default-browser-check', `--user-data-dir=${pasta}/chrome`, 'https://example.com'], { stdio: 'ignore', detached: true }).unref()
    if (app === 'Google Chrome') { await espera(6000); spawnSync('osascript', ['-e', 'tell application "Google Chrome" to activate'], { timeout: 10_000 }) }
    await espera(8000)
    const direto = spawnSync(guarda, ['--surface'], { encoding: 'utf8' })
    for (const pausa of [0, 4000, 12000]) { await espera(pausa); spawnSync(sonda, [], { stdio: 'inherit' }); for (const extra of [[], ['--pages', 'Chrome']]) { const o = spawnSync(guarda, ['--surface', ...extra], { encoding: 'utf8' }); console.log('PROBE guard', extra.join(' '), o.status, o.stdout.slice(0, 300)) } }
    spawnSync('screencapture', ['-x', path.join(pasta, `${app}.png`)])
    console.log(`\n## ${app} in front: ${direto.stdout.slice(0, 200) || `no answer, exit ${direto.status}`}`)
    await ensaio(`${app}: no lookup (control)`, { leituras: 0, pacoteMs: 21.3 })
    for (const vez of [1, 2, 3]) {
      await ensaio(`${app}: watch ${vez}, 100 ms packets`, { leituras: 0, vigiar: true, pacoteMs: 100 })
      await ensaio(`${app}: watch ${vez}, 21 ms packets`, { leituras: 0, vigiar: true, pacoteMs: 21.3 })
      await ensaio(`${app}: watch ${vez}, 100 ms packets, voice playing`, { leituras: 0, vigiar: true, pacoteMs: 100, tocar: true })
    }
  }
  // How long the watch still names the old window after a direct look names the new one.
  for (let vez = 0; vez < 10; vez++) {
    const app = vez % 2 ? 'TextEdit' : 'Google Chrome'
    vigia.read(); await espera(1500)
    const olheiro = spawn(process.execPath, [fileURLToPath(import.meta.url), 'olheiro', guarda, app], { stdio: ['ignore', 'pipe', 'inherit'] })
    let direto; olheiro.stdout.on('data', (d) => { direto ??= Number(String(d).split('\n')[0]) })
    await espera(700)
    spawn('osascript', ['-e', `tell application "${app}" to activate`], { stdio: 'ignore' })
    let visto; const fim = Date.now() + 6000
    while (Date.now() < fim && !(visto && direto)) { if (!visto && vigia.read()?.appName === app) visto = Date.now(); await espera(4) }
    console.log(JSON.stringify({ caso: `switch to ${app}`, atrasoDoVigiaMs: visto && direto ? visto - direto : 'not seen' }))
    olheiro.kill()
  }
  process.exit()
}
