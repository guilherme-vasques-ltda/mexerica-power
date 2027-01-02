import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
const RT = process.env.LAB_ROOT, wait = (ms) => new Promise((r) => setTimeout(r, ms))
const sala = spawn(RT + '/sala', [], { stdio: ['pipe', 'pipe', 'inherit'] }); let peak = []; createInterface({ input: sala.stdout }).on('line', (l) => { if (l.startsWith('falante')) peak.push(l.split(' ').at(-1).slice(0, 5)); else if (!l.startsWith('tocou')) console.log('SALA', l) })
await wait(3000)
const list = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n').filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim()).filter((v) => !v.startsWith('Luciana'))
const words = ['pare', 'para', 'chega', 'obrigado', 'pare de falar']
list.forEach((v, i) => words.forEach((w, j) => execFileSync('/usr/bin/say', ['-v', v, '-o', `/tmp/u${i}${j}.aiff`, w])))
const text = ['Sua agenda de amanhã tem reuniões de manhã e de tarde.', 'A primeira é às nove, com a equipe de vendas.', 'Depois do almoço você tem o dentista, e no fim do dia a aula de inglês.', 'O Rui pediu para mudar a reunião de quinta para sexta.', 'Separei também três hotéis perto da praia, com café da manhã.', 'O mais barato fica a dez minutos do centro e aceita cachorro.']
const long = (n) => Array.from({ length: n }, (_, i) => text[i % text.length])
const p = spawn(RT + '/skyberga-voice', [], { stdio: ['pipe', 'pipe', 'inherit'] }); let got = []
createInterface({ input: p.stdout }).on('line', (l) => { const o = JSON.parse(l); got.push([Date.now(), o.type, o.part]) })
p.once('exit', (c) => console.log('SAIU', c))
const tell = (o) => p.stdin.write(JSON.stringify(o) + '\n'); let n = 0
const say = (parts) => { got = []; tell({ op: 'say', speechId: 's' + ++n, locale: 'pt-BR', parts, listen: true }); return Date.now() }
const ended = (k) => got.some((g) => g[1] === 'over') || got.filter((g) => g[1] === 'end' || g[1] === 'cancelled').length >= k
const until = async (f, ms) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await wait(10) }
const cpu = () => execFileSync('/bin/bash', ['-c', `ps -o time=,rss= -p ${p.pid}`]).toString().trim()
tell({ op: 'warm', locale: 'pt-BR' }); await wait(4000)
for (const eco of [0.3, 1]) {
  sala.stdin.write(`eco ${eco}\n`); await wait(300)
  let t = say(long(3)); await until(() => ended(3), 40000); console.log('PRIMEIRA', eco, JSON.stringify(got.map(([a, k, q]) => [a - t, k, q])))
  for (let round = 0; round < 4; round++) { const c = cpu(); t = say(long(18)); await until(() => ended(18), 120000); console.log('SOZINHA', JSON.stringify({ eco, s: (Date.now() - t) / 1000, over: got.find((g) => g[1] === 'over')?.[0] - t || null, fins: got.filter((g) => g[1] === 'end').length, cpu: [c, cpu()], pico: peak.splice(0) })); await wait(500) }
  for (const gain of [1, 0.5]) for (let i = 0; i < 20; i++) {
    say(long(8)); await until(() => got.some((g) => g[1] === 'start'), 5000); await wait(1500 + (i * 370) % 2500)
    const early = got.some((g) => g[1] === 'over'); t = Date.now(); const v = i % list.length, w = i % words.length; sala.stdin.write(`play /tmp/u${v}${w}.aiff ${gain}\n`)
    await until(() => got.some((g) => g[1] === 'over'), 2500); const o = got.find((g) => g[1] === 'over')
    console.log('CORTA', JSON.stringify({ eco, gain, v: list[v].slice(0, 8), w: words[w], cedo: early, ms: o ? o[0] - t : null })); tell({ op: 'stop' }); await wait(700)
  }
}
p.stdin.end(); await wait(500); sala.kill(); process.exit(0)
