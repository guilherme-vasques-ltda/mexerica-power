import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const O = process.env.LAB_OUT, dir = O + '/fala'; mkdirSync(dir, { recursive: true })
const voices = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n').filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim())
console.log('VOZES', voices.join(', '))
const cases = []
function add(id, file, nome) {
  const today = nome === 'sky' ? { hints: ['Skyberga'], model: 'hoje' } : { hints: ['Berga'] }
  cases.push({ id: id + '|hoje', file, locale: 'pt-BR', speed: 10, ...today })
  cases.push({ id: id + '|novo', file, locale: 'pt-BR', speed: 10, hints: ['Berga', 'Ei Berga', 'Hey Berga', 'Skyberga'], model: 'novo' })
}
const names = { berga: 'Bérga', ei: 'Ei, Bérga', hey: 'Rêi, Bérga', sky: 'Iscaibérga' }
for (const v of voices) for (const [k, n] of Object.entries(names)) ['', ', abre a agenda de amanhã', ', que horas são'].forEach((a, i) => {
  const f = `${dir}/${cases.length}.wav`
  if (!spawnSync('/usr/bin/say', ['-v', v, '-o', f, '--file-format=WAVE', '--data-format=LEI16@22050', n + a]).status) add(`mac-${v.split(' ')[0]}|${k}|${i}|limpo`, f, k)
})
for (const r of JSON.parse(readFileSync('lab/fx/casos.json', 'utf8'))) add(`${r.voz}|${r.nome}|${r.pedido}|${r.ruido}`, `${process.cwd()}/lab/fx/${r.id}.m4a`, r.nome)
writeFileSync('/tmp/casos.json', JSON.stringify(cases)); console.log('CASOS', cases.length)
spawnSync(process.env.LAB_ROOT + '/sonda', ['/tmp/casos.json'], { stdio: 'inherit', timeout: 1700000 })
