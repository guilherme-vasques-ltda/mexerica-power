import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const O = process.env.LAB_OUT, dir = O + '/fala', part = readFileSync('lab/parte', 'utf8').trim(); mkdirSync(dir, { recursive: true })
const list = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n')
const voices = list.filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim())
const cases = []; let k = 0
const modes = [['dica'], ['leve', 'leve'], ['peso', 'peso'], ['frases', 'frases']]
function add(v, id, text) {
  const f = dir + '/' + (k++) + '.wav'
  const r = spawnSync('/usr/bin/say', ['-v', v, '-o', f, '--file-format=WAVE', '--data-format=LEI16@22050', text])
  if (r.status) return console.log('say', v, String(r.stderr))
  for (const [m, model] of modes) cases.push({ id: v.split(' ')[0] + '|' + id + '|' + m, file: f, locale: 'pt-BR', hints: ['Skyberga'], speed: 10, model })
}
if (part === 'nome') {
  const names = { sky: 'Skyberga', iscai: 'Iscaibérga', scai: 'Scaibérga', esqui: 'Isquibérga' }
  const asks = ['abre a agenda de amanhã', 'abre o Safari', 'rola para baixo', 'pausar', 'que horas são', 'me ajuda a escrever este e-mail', 'qual é o total desta planilha', 'procura um voo para Recife']
  for (const v of voices) for (const [nk, n] of Object.entries(names)) asks.forEach((a, i) => { add(v, nk + '|' + i + ',', n + ', ' + a); if (i < 3) add(v, nk + '|' + i, n + ' ' + a) })
} else {
  const { duros, comuns } = JSON.parse(readFileSync('lab/comuns.json', 'utf8'))
  for (const v of voices.filter((x) => /Luciana|Reed|Shelley/.test(x))) { duros.forEach((t) => add(v, 'duro|' + t, t)); comuns.forEach((t) => add(v, 'comum|' + t, t)) }
}
writeFileSync('/tmp/casos.json', JSON.stringify(cases)); console.log('CASOS', cases.length)
spawnSync(process.env.LAB_ROOT + '/sonda', ['/tmp/casos.json'], { stdio: 'inherit', timeout: 1500000 })
