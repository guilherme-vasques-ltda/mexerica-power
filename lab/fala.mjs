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

const dir = process.env.LAB_OUT
for (const [name, eco] of [['baixo', 0.3], ['alto', 1]]) {
  const p = spawn(RT + '/skyberga-voice', [], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, DUMP: `${dir}/${name}.f32`, SEM_PARAR: '1' } }); let got = [], tape = []
  createInterface({ input: p.stdout }).on('line', (l) => { const o = JSON.parse(l); o.type === 'fita' ? tape.push([Date.now(), o.desvio, o.n, o.hz]) : got.push([Date.now(), o.type, o.part]) })
  const tell = (o) => p.stdin.write(JSON.stringify(o) + '\n'); sala.stdin.write(`eco ${eco}\n`); tell({ op: 'warm', locale: 'pt-BR' }); await wait(4000)
  tell({ op: 'say', speechId: 'a', locale: 'pt-BR', parts: long(28), listen: true }); const t = Date.now(); while (got.filter((g) => g[1] === 'end').length < 28 && Date.now() - t < 170000) await wait(50)
  console.log('SOZINHA', name, JSON.stringify({ de: t, ate: Date.now(), fita: tape.slice(0, 40), fitas: tape.length })); await wait(1000)
  for (let b = 0; b < 2; b++) { got = []; tell({ op: 'say', speechId: 'b' + b, locale: 'pt-BR', parts: long(18), listen: true }); await wait(4000)
    for (let i = 0; i < 16; i++) { const v = i % list.length, w = (i + b) % words.length; console.log('FALA', JSON.stringify({ name, em: Date.now(), v: list[v].slice(0, 8), w: words[w], ganho: b ? 0.5 : 1 })); sala.stdin.write(`play /tmp/u${v}${w}.aiff ${b ? 0.5 : 1}\n`); await wait(3300) }
    tell({ op: 'stop' }); await wait(1000) }
  p.stdin.end(); await wait(800); p.kill()
}
sala.kill(); process.exit(0)
