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
const talk = 'e aí eu falei com o meu irmão sobre a viagem da semana que vem porque ele quer levar as crianças para a praia mas a previsão do tempo diz que vai chover todos os dias então a gente pensou em ir para o sítio da minha tia que fica perto da cidade e tem uma piscina coberta e um fogão de lenha onde ela faz um bolo de milho muito bom que todo mundo gosta e depois a gente volta no domingo de tarde para não pegar trânsito na estrada'
const long = 'escreve um e-mail para a equipe dizendo que a reunião de quinta passou para sexta às dez da manhã na sala grande'
const short = [['curto', 'Iscaibérga, rola para baixo'], ['longo', 'Iscaibérga, ' + long], ['conversa junto', 'Iscaibérga, rola para baixo ' + talk], ['conversa sem nome', talk], ['curto depois', 'Iscaibérga, rola para baixo'], ['nome, pausa e longo', 'Iscaibérga [[slnc 3500]] ' + long], ['so o nome', 'Iscaibérga'], ['curto no fim', 'Iscaibérga, rola para baixo']]
for (const v of voices) for (const [k, text] of short) { got = []; t0 = performance.now(); await say(v, text!); const said = Math.round(performance.now() - t0); await wait(k === 'so o nome' ? 9000 : 5500); console.log('LIMITE ' + JSON.stringify({ voz: v.split(' ')[0], caso: k, falouMs: said, faz: got.filter((g) => g[1] === 'faz').map((g) => [g[0], g[2].length, g[2]]), tela: got.filter((g) => g[1] === 'show').map((g) => [g[0], g[2].type, g[2].code ?? (g[2].text ?? '').length]), finais: got.filter((g) => g[1] === 'asr').map((g) => [g[0], g[2]]) })) }
voice.dispose(); process.exit(0)
