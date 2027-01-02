import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
const D = '../apps/desktop/electron/main/mexerica/skyberga/voice/', RT = process.env.LAB_ROOT as string
const { createSpeech, partsOf } = await import(D + 'speech.ts')
const { createAnswerAloud } = await import(D + 'answer-aloud.ts')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
let sounds: [string, number][] = []
const onda = spawn(RT + '/onda', [], { stdio: ['ignore', 'pipe', 'inherit'] })
createInterface({ input: onda.stdout }).on('line', (l) => { const [k, t] = l.split(' '); sounds.push([k!, Number(t)]) })
await wait(2000)
const ANSWERS = [
  'São três horas da tarde. Você tem uma reunião às quatro com a equipe de vendas. Quer que eu abra a agenda e mostre quem confirmou presença?',
  'Encontrei dois voos para o Recife na sexta. O primeiro sai às nove da manhã e chega ao meio-dia. O segundo sai às seis da tarde, com uma parada em Salvador. O primeiro é o mais barato.',
  'O total da planilha é de doze mil e quatrocentos reais. Isso é oito por cento a mais do que no mês passado. A maior parte do aumento veio de frete.',
]
const RATE = 80
const rows: any[] = []
for (let n = 0; n < 24; n++) for (const way of n % 2 ? ['novo', 'antigo'] : ['antigo', 'novo']) for (const state of ['fria', 'quente']) {
  const text = ANSWERS[n % 3]!
  const speech = createSpeech({ executable: RT + '/skyberga-voice' })
  const aloud = createAnswerAloud({ speech, locale: () => 'pt-BR', answered: () => {} })
  if (state === 'quente') { speech.say(['Oi.'], 'pt-BR'); await wait(200); while (speech.saying()) await wait(30); await wait(500) }
  sounds = []
  // The person talks for 1.5 s, and the model thinks for 0.8 s before the first letter.
  if (way === 'novo') speech.warm('pt-BR')
  await wait(2300)
  const loose = sounds.length, t0 = Date.now()
  for (let at = 0; at < text.length; at += 4) {
    if (way === 'novo') aloud.hear(text.slice(0, at + 4), at + 4 >= text.length)
    const due = t0 + ((at + 4) / RATE) * 1000
    await wait(Math.max(0, due - Date.now()))
  }
  const written = Date.now() - t0
  if (way === 'antigo') speech.say(partsOf(text, 'pt-BR'), 'pt-BR')
  for (let k = 0; k < 200 && !speech.saying(); k++) await wait(10)
  while (speech.saying()) await wait(30)
  await wait(400)
  const som = sounds.filter(([k]) => k === 'som').map(([, t]) => t - t0), fim = sounds.filter(([k]) => k === 'fim').map(([, t]) => t - t0)
  const gaps = som.slice(1).map((s, i) => s - fim[i]!)
  const row = { n, way, state, first: som[0], written, end: fim.at(-1), gaps, loose }
  rows.push(row); console.log(JSON.stringify(row)); aloud.dispose(); speech.dispose(); await wait(300)
}
const q = (v: number[], p: number) => v.sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))]
for (const way of ['antigo', 'novo']) for (const state of ['fria', 'quente']) { const r = rows.filter((x) => x.way === way && x.state === state)
  console.log('TOTAL', way, state, 'primeiro som med/p95', q(r.map((x) => x.first), .5), q(r.map((x) => x.first), .95), 'fim med', q(r.map((x) => x.end), .5), 'maior pausa med/max', q(r.map((x) => Math.max(0, ...x.gaps)), .5), q(r.map((x) => Math.max(0, ...x.gaps)), 1)) }
onda.kill(); process.exit(0)
