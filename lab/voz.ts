// Real voice proof: the app's own engine and panel voice, a virtual microphone and the `say` command.
import { execFileSync, spawn } from 'node:child_process'
const D = '../apps/desktop/electron/main/mexerica/skyberga/'
const { createAppleSpeechAsrEngine } = await import(D + 'voice/asr.ts')
const { createPanelVoice } = await import(D + 'panel-voice.ts')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const say = (voice: string, text: string) => new Promise<void>((r) => spawn('/usr/bin/say', ['-v', voice, text], { stdio: 'inherit' }).once('exit', () => r()))
const voices = execFileSync('/usr/bin/say', ['-v', '?']).toString()
const voiceOf = (tag: string, first: string[]) => first.find((v) => new RegExp('^' + v + '\\s', 'm').test(voices)) ?? voices.split('\n').find((l) => l.includes(tag))?.split(/\s{2,}/)[0]
const pt = voiceOf('pt_BR', ['Luciana']), en = voiceOf('en_US', ['Samantha'])
console.log('voices', pt, en)
const state = { session: { id: 's1', pointing: false }, live: false, locale: 'pt-BR', quick: { enabled: true, voiceLocal: true, voiceContinuous: false, wakeWord: 'skyberga' } }
let got: any[] = []; let t0 = 0
const note = (kind: string, v: unknown) => { got.push([Math.round(performance.now() - t0), kind, v]) }
const asr = createAppleSpeechAsrEngine({ executable: process.env.LAB_ROOT + '/skyberga-asr' })
asr.onEvent((e: any) => { if (e.type !== 'level' && e.type !== 'partial') note('asr', e) })
const voice = createPanelVoice({
  asr, settings: () => ({ quick: state.quick, listenWhilePointing: true }), session: () => state.session, liveOn: () => state.live,
  microphone: { granted: () => true, ask: async () => true },
  control: (a: string) => note('control', a), instant: () => ({ handled: false }) as any,
  send: (t: string) => note('send', t), show: (u: unknown) => note('show', u), used: () => {}, locale: () => state.locale,
} as any)
const start = () => { got = []; t0 = performance.now() }
const report = (name: string) => console.log('CASO ' + JSON.stringify({ name, got }))
async function hold(name: string, locale: string, v: string | undefined, text: string) {
  if (!v) return console.log('CASO ' + JSON.stringify({ name, semVoz: true }))
  state.locale = locale; start(); voice.request('startVoice')
  for (let k = 0; k < 60 && !got.some((g) => g[1] === 'asr' || g[2]?.type === 'notice'); k++) await wait(100)
  await wait(300); await say(v, text); await wait(300); note('solta', text); voice.request('stopVoice'); await wait(4000); report(name)
}
for (let i = 1; i <= 3; i++) await hold('segurar pt ' + i, 'pt-BR', pt, 'Explica para mim o que aparece nesta tela')
await hold('comando pt', 'pt-BR', pt, 'Pausar')
await hold('segurar en', 'en-US', en, 'Explain what is on this screen')
await hold('comando en', 'en-US', en, 'Stop')
await hold('idioma ausente', 'gn', en, 'hello')
for (const [locale, v, noise, call] of [['pt-BR', pt, 'Vamos almoçar mais tarde', 'Skyberga, abre a agenda de amanhã'], ['en-US', en, 'Let us have lunch later', 'Skyberga, open the calendar for tomorrow']] as const) {
  if (!v) continue
  state.locale = locale; start(); state.quick.voiceContinuous = true; state.session = { id: 'w' + locale, pointing: false }; voice.changed(); await wait(2500)
  await say(v, noise); await wait(3500); note('marca', 'agora com o nome'); await say(v, call); await wait(5000)
  state.live = true; voice.refresh(); await wait(300); note('marca', 'live ligado'); state.live = false; state.quick.voiceContinuous = false; voice.changed(); await wait(300); report('palavra ' + locale)
}
state.locale = 'pt-BR'; start(); state.session = { id: 's9', pointing: true }; voice.refresh(); await wait(2000); if (pt) await say(pt, 'O que é este botão'); await wait(300); state.session = { id: 's9', pointing: false }; voice.refresh(); await wait(4000); report('apontar')
voice.dispose(); process.exit(0)
