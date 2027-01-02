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
const raw = createAppleSpeechAsrEngine({ executable: RT + '/skyberga-asr' })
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
const say = (f: string, t: string) => { execFileSync('/usr/bin/say', ['-v', 'Luciana', '-o', f, t]); return f }
const inteiro = say('/tmp/n0.aiff', 'não apaga a pasta Fotos'), pausa = say('/tmp/n1.aiff', 'não [[slnc 1000]] apaga a pasta Fotos'), longa = say('/tmp/n2.aiff', 'não [[slnc 2200]] apaga a pasta Fotos')
const names = ['k-dora_ei', 'k-alex_ei', 'k-santa_sky', 's-0_sky', 's-1_sky', 's-2_ei', 's-3_sky', 's-4_sky', 's-5_sky', 's-6_sky', 's-7_sky', 's-8_sky', 's-9_sky', 'cadu_ei', 's-0_ei']
let n = 0
for (const caso of ['resposta-chega', 'com-pausa', 'pausa-longa', 'falando']) for (const nome of names) {
  voice.refresh(); await wait(9000); got = []; t0 = performance.now(); const id = 'r' + ++n
  if (caso === 'falando') { aloud.hear(id, 'Sua agenda de amanhã tem reuniões de manhã e de tarde. A primeira é às nove, com a equipe de vendas. Depois do almoço você tem o dentista. ', false); await wait(2500) }
  await play(process.cwd() + `/lab/fx/${nome}_0-limpo.m4a`); note('marca', 'nome dito')
  await wait(900); if (caso !== 'falando') aloud.hear(id, 'Pronto, terminei de organizar a sua agenda de amanhã. A primeira reunião é às nove. ', false)
  await wait(1100 + (n * 310) % 1500); const named = voice.turn().turn; note('marca', 'pedido ' + named)
  await play(caso === 'pausa-longa' ? longa : caso === 'com-pausa' ? pausa : inteiro); note('marca', 'fim')
  await wait(3500); aloud.hear(id, 'Pronto, terminei de organizar a sua agenda de amanhã. A primeira reunião é às nove.', true); speech.stop()
  console.log('NAO ' + JSON.stringify({ caso, nome, turno: named, faz: got.filter((g) => g[1] === 'faz').map((g) => g[2]), tudo: got }))
}
voice.dispose(); speech.dispose(); sala.kill(); process.exit(0)
