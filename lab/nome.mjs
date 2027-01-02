import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const part = Number(readFileSync('lab/parte', 'utf8')), todos = []
mkdirSync('/tmp/c', { recursive: true })
for (const [k, x] of JSON.parse(readFileSync('lab/partes.json', 'utf8'))[part].entries()) try {
  const f = '/tmp/c/o' + k + '.' + x.url.split('.').at(-1)
  execFileSync('/usr/bin/curl', ['-fsSL', '--retry', '4', '--retry-all-errors', x.url, '-o', f]); execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', f, f + '.wav'])
  const r = JSON.parse(execFileSync('/usr/bin/python3', ['lab/corta.py', f + '.wav', '/tmp/c', x.tipo + k, '120', String(x.ate)], { maxBuffer: 1e8 }).toString())
  console.log('FONTE', JSON.stringify({ k: x.tipo + k, id: x.id, s: r.s, pedidos: r.casos.length })); todos.push(r.casos)
} catch (e) { console.log('FALHOU', x.id, String(e).slice(0, 200)) }
const casos = []; for (let i = 0; todos.some((t) => t[i]); i++) for (const t of todos) if (t[i]) casos.push(t[i])
writeFileSync('/tmp/casos.json', JSON.stringify(casos)); spawnSync(process.env.LAB_ROOT + '/sonda', ['/tmp/casos.json'], { stdio: 'inherit', timeout: 1700000 })
