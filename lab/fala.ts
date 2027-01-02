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
const ps = () => execFileSync('/bin/bash', ['-c', `ps -axo pid,rss,time,comm | grep -iE 'antes|skyberga-asr|localspeech|coreaudiod' | grep -v grep`]).toString().trim().split('\n').map((l) => l.trim().split(/\s+/))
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
// A quiet room: soft brown-like noise near -52 dBFS.
const n = 48000 * 200, wav = Buffer.alloc(44 + n * 2); wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40)
let y = 0; for (let i = 0; i < n; i++) { y = 0.95 * y + (Math.random() * 2 - 1) * 0.0014; wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, y)) * 32767), 44 + i * 2) }
writeFileSync('/tmp/sala.wav', wav)
await wait(8000); await weight('silencio', 60_000)
const all = JSON.parse(readFileSync('lab/fx/casos.json', 'utf8')).filter((r: any) => r.pedido && !['jeff', 'edresson', 'tugao', 'faber'].includes(r.voz) && ['ei', 'sky'].includes(r.nome))
const pick = all.filter((_: any, i: number) => i % 3 === 0)
console.log('TOTAL', all.length, pick.length)
for (const r of pick.slice(0, 40)) await one(`lab/fx/${r.id}.m4a`, { tipo: 'nome', id: r.id, pedido: r.pedido, ruido: r.ruido })
for (const ms of [600, 900, 1100, 1300]) for (const [k, [a, b]] of [['Ei Berga, escreve para o Rui', 'que eu chego às dez'], ['Ei Berga, procura um hotel', 'perto da praia']].entries()) {
  execFileSync('/usr/bin/say', ['-v', 'Luciana', '-o', '/tmp/p.aiff', `${a} [[slnc ${ms}]] ${b}`]); await one('/tmp/p.aiff', { tipo: 'pausa', ms, id: 'p' + k, pedido: b })
}
for (const t of ['Ei Berga, rola para baixo', 'Ei Berga, pausa', 'Ei Berga, volta', 'Ei Berga, rola para cima']) { execFileSync('/usr/bin/say', ['-v', 'Luciana', '-o', '/tmp/p.aiff', t]); await one('/tmp/p.aiff', { tipo: 'comando', id: t, pedido: t }) }
const room = spawn('/usr/bin/afplay', ['/tmp/sala.wav']); await wait(12000); await weight('sala', 50_000)
for (const r of pick.filter((r: any) => r.ruido === 'limpo').slice(0, 12)) await one(`lab/fx/${r.id}.m4a`, { tipo: 'sala', id: r.id, pedido: r.pedido })
room.kill(); voice.dispose(); process.exit(0)
