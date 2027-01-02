// The app's own engine and panel voice, a virtual microphone and recorded voices.
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const D = '../apps/desktop/electron/main/mexerica/skyberga/'
const { createAppleSpeechAsrEngine } = await import(D + 'voice/asr.ts')
const { createPanelVoice } = await import(D + 'panel-voice.ts')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const play = (f: string) => new Promise<void>((r) => spawn('/usr/bin/afplay', [f], { stdio: 'inherit' }).once('exit', () => r()))
const state = { session: { id: 's1', pointing: false }, quick: { enabled: true, voiceLocal: true, voiceContinuous: true, wakeWord: 'berga', words: [], quietMusic: false } }
let got: any[] = []; let t0 = performance.now()
const note = (kind: string, v: unknown) => { got.push([Math.round(performance.now() - t0), kind, v]) }
const asr = createAppleSpeechAsrEngine({ executable: process.env.LAB_ROOT + '/' + process.env.LAB_ASR })
asr.onEvent((e: any) => { if (e.type !== 'level') note(e.type === 'partial' ? 'parcial' : 'asr', e.text ?? e.type + (e.code ?? '')) })
const voice = createPanelVoice({
  asr, settings: () => ({ quick: state.quick, listenWhilePointing: false }), session: () => state.session, liveOn: () => false,
  microphone: { granted: () => true, ask: async () => true },
  work: { activity: () => ({ step: null, hold: false }), onActivity: () => () => {}, paused: () => false },
  control: (a: string) => note('faz', a), instant: () => ({ handled: false }),
  send: (t: string) => note('faz', t), show: (u: any) => { if (u.type !== 'phase') note('show', u.type + (u.on ?? u.code ?? '')) }, used: () => {}, locale: () => 'pt-BR',
} as any)
voice.changed(); for (let k = 0; k < 150 && !got.some((g) => g[2] === 'ready'); k++) await wait(100)
console.log('ABRIU', JSON.stringify(got))

const who = process.env.LAB_ASR
const ps = () => execFileSync('/bin/bash', ['-c', `ps -axo pid,rss,time,comm | grep -iE 'antes|quatro|skyberga-asr|localspeech|coreaudiod' | grep -v grep`]).toString().trim().split('\n').map((l) => l.trim().split(/\s+/))
const sec = (t: string) => t.split(':').reduce((a, b) => a * 60 + Number(b), 0)
async function weight(name: string, ms: number) {
  const a = ps(), t = Date.now(); await wait(ms); const b = ps(), s = (Date.now() - t) / 1000
  console.log('PESO ' + JSON.stringify({ who, name, ps: b.map(([pid, rss, time, comm]) => { const x = a.find((y) => y[0] === pid); return [comm.split('/').pop(), Math.round(Number(rss) / 1024), x ? +((sec(time) - sec(x[2])) / s * 100).toFixed(1) : 'novo'] }) }))
}
async function one(f: string, info: object) {
  await wait(3200); got = []; t0 = performance.now(); await play(f); const end = Math.round(performance.now() - t0)
  for (let k = 0; k < 40 && !got.some((g) => g[1] === 'faz'); k++) await wait(100)
  await wait(400)
  console.log('CASO ' + JSON.stringify({ who, ...info, fim: end, faz: got.filter((g) => g[1] === 'faz'), asr: got.filter((g) => g[1] === 'asr'), parcial: got.filter((g) => g[1] === 'parcial').slice(0, 1), ultimo: got.filter((g) => g[1] === 'parcial').at(-1) ?? null }))
}

const wavOf = (f: string) => { execFileSync('/usr/bin/afconvert', [f, '/tmp/q.wav', '-d', 'LEI16@48000', '-f', 'WAVE', '-c', '1']); const b = readFileSync('/tmp/q.wav'); const at = b.indexOf('data') + 8; return new Int16Array(b.buffer.slice(b.byteOffset + at, b.byteOffset + at + ((b.length - at) & ~1))) }
function rmsOf(x: Int16Array) { const l: number[] = []; for (let i = 0; i + 4800 <= x.length; i += 4800) { let s = 0; for (let k = 0; k < 4800; k++) s += (x[i + k] / 32768) ** 2; l.push(s / 4800) } const top = [...l].sort((a, b) => b - a)[Math.floor(l.length * 0.05)]; const on = l.filter((v) => v > top / 316); return Math.sqrt(on.reduce((a, b) => a + b, 0) / on.length) }
function noise(path: string, rms: number, sec: number) {
  const n = 48000 * sec, y = new Float64Array(n); let p = 0, s = 0; for (let i = 0; i < n; i++) { p = 0.95 * p + Math.random() * 2 - 1; y[i] = p; s += p * p } const g = rms / Math.sqrt(s / n)
  const wav = Buffer.alloc(44 + n * 2); wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(y[i] * g * 32767))), 44 + i * 2); writeFileSync(path, wav)
}
const asks = ['Ei Berga, escreve para o Rui que eu chego às dez e que a reunião ficou para amanhã cedo', 'Ei Berga, procura um hotel perto da praia com café da manhã e piscina para quatro pessoas', 'Skyberga, me explica como funciona o imposto de renda para quem trabalha por conta própria']
asks.forEach((t, i) => execFileSync('/usr/bin/say', ['-v', 'Luciana', '-o', `/tmp/a${i}.aiff`, t]))
const level = rmsOf(wavOf('/tmp/a0.aiff')); console.log('VOZ dB', 20 * Math.log10(level))
await wait(3000)

for (const snr of [12, 5, 3]) {
  noise('/tmp/r.wav', level / 10 ** (snr / 20), 260); const room = spawn('/usr/bin/afplay', ['/tmp/r.wav']); await wait(9000)
  for (let k = 0; k < (snr === 12 ? 2 : 5); k++) for (let i = 0; i < asks.length; i++) await one(`/tmp/a${i}.aiff`, { tipo: 'longo', snr, id: i + '-' + k, pedido: asks[i].split(', ')[1] })
  room.kill(); await wait(1500)
}
if (who === 'skyberga-asr') {
  const all = JSON.parse(readFileSync('lab/fx/casos.json', 'utf8')).filter((r: any) => r.pedido && !['jeff', 'edresson', 'tugao', 'faber'].includes(r.voz) && ['ei', 'sky'].includes(r.nome))
  const clean = all.filter((r: any) => r.ruido === 'limpo').filter((_: any, i: number) => i % 4 === 0).slice(0, 14)
  for (const r of clean) await one(`lab/fx/${r.id}.m4a`, { tipo: 'nome', fundo: 'nenhum', id: r.id, pedido: r.pedido })
  for (const snr of [30, 20]) { noise('/tmp/r.wav', rmsOf(wavOf(`lab/fx/${clean[0].id}.m4a`)) / 10 ** (snr / 20), 200); const room = spawn('/usr/bin/afplay', ['/tmp/r.wav']); await wait(9000)
    for (const r of clean) await one(`lab/fx/${r.id}.m4a`, { tipo: 'nome', fundo: snr, id: r.id, pedido: r.pedido })
    room.kill(); await wait(1500) }
}
voice.dispose(); process.exit(0)
