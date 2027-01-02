// The app's own engine and panel voice, a virtual microphone and recorded voices.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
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
const all = JSON.parse(readFileSync('lab/fx/casos.json', 'utf8')).filter((r: any) => r.pedido)
const begin = performance.now()
for (const r of all) {
  if (performance.now() - begin > 29 * 60_000) { console.log('PAROU'); break }
  got = []; t0 = performance.now(); await play(`lab/fx/${r.id}.m4a`); const end = Math.round(performance.now() - t0)
  for (let k = 0; k < 40 && !got.some((g) => g[1] === 'asr'); k++) await wait(100)
  await wait(300)
  console.log('CASO ' + JSON.stringify({ ...r, fim: end, faz: got.filter((g) => g[1] === 'faz').map((g) => g[2]), heard: got.find((g) => g[2] === 'heard')?.[0] ?? null, asr: got.filter((g) => g[1] === 'asr'), primeira: got.find((g) => g[1] === 'parcial')?.[0] ?? null }))
}
voice.dispose(); process.exit(0)
