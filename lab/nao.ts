// "não apaga a pasta Fotos": the app's own ear, voice and turn, with two virtual devices.
import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
const D = '../apps/desktop/electron/main/mexerica/skyberga/'
const { createAppleSpeechAsrEngine } = await import(D + 'voice/asr.ts')
const { createPanelVoice } = await import(D + 'panel-voice.ts')
const { createSpeech } = await import(D + 'voice/speech.ts')
const { createAnswerAloud } = await import(D + 'voice/answer-aloud.ts')
const { withoutOwnVoice } = await import(D + 'voice/own-voice.ts')
const RT = process.env.LAB_ROOT!, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sala = spawn(RT + '/sala', [], { stdio: ['pipe', 'pipe', 'inherit'] }); createInterface({ input: sala.stdout! }).resume(); await wait(3000)
const secs = (f: string) => Number(/estimated duration: ([\d.]+)/.exec(execFileSync('/usr/bin/afinfo', [f]).toString())![1])
const play = async (f: string) => { sala.stdin!.write('play ' + f + ' 1\n'); await wait(secs(f) * 1000) }
let got: any[] = [], t0 = performance.now(); const note = (k: string, v: unknown) => { got.push([Math.round(performance.now() - t0), k, v]) }
const raw = createAppleSpeechAsrEngine({ executable: RT + '/' + process.env.LAB_ASR })
raw.onEvent((e: any) => { if (e.type !== 'level') note('ouviu', e.type + ' ' + (e.text ?? e.code ?? '')) })
let voice: any, aloud: any
const speech = createSpeech({ executable: RT + '/skyberga-voice', theirs: () => aloud.theirs(), hears: () => voice.turn().mic })
speech.onEvent((e: any) => note('voz', e.event))
aloud = createAnswerAloud({ speech, locale: () => 'pt-BR', answered: () => voice.answered() })
voice = createPanelVoice({
  asr: withoutOwnVoice(raw, speech, () => { if (aloud.over()) voice.answered() }),
  settings: () => ({ quick: { enabled: true, voiceLocal: true, voiceContinuous: true, wakeWord: 'berga', words: [], quietMusic: false }, listenWhilePointing: false }),
  session: () => ({ id: 's1', pointing: false }), liveOn: () => false, microphone: { granted: () => true, ask: async () => true },
  work: { activity: () => ({ step: null, hold: false }), onActivity: () => () => {}, paused: () => false },
  control: (a: string) => note('faz', 'controle ' + a), instant: () => ({ handled: false }),
  send: (t: string) => note('faz', t), show: (u: any) => { if (u.type !== 'phase') note('tela', u.type + (u.on ?? u.code ?? u.text ?? '')) }, used: () => {},
  onTurn: () => { aloud.turn('talking', voice.theirs()); speech.turned() }, onCalled: () => speech.warm('pt-BR'), locale: () => 'pt-BR',
} as any)
sala.stdin!.write('eco 0.3\n'); voice.changed(); for (let k = 0; k < 150 && !got.some((g) => String(g[2]).startsWith('ready')); k++) await wait(100)
console.log('ABRIU', JSON.stringify(got)); speech.warm('pt-BR'); await wait(3000)
const list = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n').filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim())
console.log('VOZES', list.join(', '))
const names = ['k-dora_ei', 'k-santa_sky', 's-0_sky', 's-1_sky', 's-2_ei', 's-4_sky', 's-5_sky', 's-7_sky', 's-9_sky', 'cadu_ei']
let n = 0
for (const pausa of [1000, 2100, 2300, 2700]) for (const nome of names) {
  const fala = list[n % list.length], f = `/tmp/q${n}.aiff`; execFileSync('/usr/bin/say', ['-v', fala, '-o', f, `não [[slnc ${pausa}]] apaga a pasta Fotos`])
  voice.refresh(); await wait(9000); got = []; t0 = performance.now(); n++
  await play(process.cwd() + `/lab/fx/${nome}_0-limpo.m4a`); note('marca', 'nome dito'); await wait(1800 + (n * 310) % 900); const named = voice.turn().turn; note('marca', 'pedido ' + named)
  await play(f); note('marca', 'fim'); await wait(4500)
  console.log('NAO ' + JSON.stringify({ caso: process.env.LAB_ASR + ' ' + pausa, nome, fala, turno: named, faz: got.filter((g) => g[1] === 'faz').map((g) => g[2]), tudo: got }))
}
// 26 knocks that are no word: the ear must still be there after them.
got = []; t0 = performance.now(); for (let k = 0; k < 26; k++) { sala.stdin!.write('play /System/Library/Sounds/Tink.aiff 1\n'); await wait(4200) }
const batidas = got; got = []; await wait(3000); const q = '/tmp/h.aiff'; execFileSync('/usr/bin/say', ['-v', 'Luciana', '-o', q, 'que horas são'])
await play(process.cwd() + '/lab/fx/s-5_sky_0-limpo.m4a'); await wait(1800); await play(q); await wait(4000)
console.log('BATIDAS ' + JSON.stringify({ asr: process.env.LAB_ASR, batidas: batidas.map((g) => g[2]), faz: got.filter((g) => g[1] === 'faz').map((g) => g[2]) }))
const cpu = () => execFileSync('/bin/bash', ['-c', `ps -axo time,comm | grep -E 'skyberga-asr|/antes|localspeech' | grep -v grep`]).toString().trim(); await wait(6000); const c0 = cpu(); await wait(30000); console.log('REPOUSO', process.env.LAB_ASR, JSON.stringify([c0, cpu()]))
voice.dispose(); speech.dispose(); sala.kill(); process.exit(0)
