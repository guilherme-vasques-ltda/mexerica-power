// The app's own engine and panel voice, a virtual microphone and the `say` command.
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
const D = '../apps/desktop/electron/main/mexerica/skyberga/'
const { createAppleSpeechAsrEngine } = await import(D + 'voice/asr.ts')
const { createPanelVoice } = await import(D + 'panel-voice.ts')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const list = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n').filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim())
const voices = ['Luciana', 'Eddy', 'Grandpa', 'Reed'].map((v) => list.find((l) => l.startsWith(v))!).filter(Boolean)
const say = (voice: string, text: string) => new Promise<void>((r) => spawn('/usr/bin/say', ['-v', voice, text], { stdio: 'inherit' }).once('exit', () => r()))
const state = { session: { id: 's1', pointing: false }, quick: { enabled: true, voiceLocal: true, voiceContinuous: true, wakeWord: 'skyberga' } }
let got: any[] = []; let t0 = performance.now()
const note = (kind: string, v: unknown) => { got.push([Math.round(performance.now() - t0), kind, v]) }
const asr = createAppleSpeechAsrEngine({ executable: process.env.LAB_ROOT + '/' + process.env.LAB_ASR })
asr.onEvent((e: any) => { if (e.type !== 'level' && e.type !== 'partial') note('asr', e.text ?? e.type + (e.code ?? '')) })
const voice = createPanelVoice({
  asr, settings: () => ({ quick: state.quick, listenWhilePointing: false }), session: () => state.session, liveOn: () => false,
  microphone: { granted: () => true, ask: async () => true },
  control: (a: string) => note('faz', a), instant: () => ({ handled: false }) as any,
  send: (t: string) => note('faz', t), show: (u: any) => { if (u.type !== 'phase') note('show', u) }, used: () => {}, locale: () => 'pt-BR',
} as any)
const out = (name: string) => console.log('CASO ' + JSON.stringify({ name, faz: got.filter((g) => g[1] === 'faz').map((g) => g[2]), asr: got.filter((g) => g[1] !== 'faz') }))
voice.changed(); for (let k = 0; k < 100 && !got.some((g) => g[2]?.on); k++) await wait(100)
out('abriu')
const asks = [', abre a agenda de amanhã', ', explica para mim o que aparece nesta tela', ' [[slnc 900]] rola para baixo', ' [[slnc 2000]] qual é o total desta planilha', ', explica para mim [[slnc 700]] o que aparece nesta tela', ', pausar']
for (const name of ['Iscaibérga', 'Scaibérga']) for (const v of voices) for (const a of asks) { got = []; t0 = performance.now(); await say(v, name + a); await wait(4500); out([v.split(' ')[0], name, a].join('|')) }
await wait(6500)
const { duros, comuns } = JSON.parse(readFileSync('lab/comuns.json', 'utf8'))
got = []; t0 = performance.now(); let n = 0
for (const [i, t] of [...duros.filter((_: string, i: number) => i % 3 === 0), ...comuns.filter((_: string, i: number) => i % 6 === 0)].entries()) { n++; await say(voices[i % voices.length], t); await wait(1600) }
await wait(3000); console.log('CONVERSA ' + JSON.stringify({ frases: n, faz: got.filter((g) => g[1] === 'faz'), ouvidas: got.filter((g) => g[1] === 'asr').length }))
state.quick.voiceContinuous = false; voice.changed(); await wait(300)
for (const v of voices) { got = []; t0 = performance.now(); voice.request('startVoice'); await wait(1500); await say(v, 'Explica para mim [[slnc 3000]] o que aparece nesta tela'); await wait(300); voice.request('stopVoice'); await wait(3500); out('segurar com pausa|' + v) }
voice.dispose(); process.exit(0)
