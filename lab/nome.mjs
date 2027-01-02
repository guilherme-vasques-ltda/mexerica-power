import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const good = JSON.parse(readFileSync('lab/fx/casos.json', 'utf8')).filter((r) => r.pedido && r.ruido === 'limpo' && !['jeff', 'edresson', 'tugao', 'faber'].includes(r.voz) && ['ei', 'hey', 'sky'].includes(r.nome)).filter((_, i) => i % 3 !== 2)
const cases = []
for (const close of [150, 250, 400, 1500]) for (const r of good) cases.push({ id: `${r.voz}|${r.nome}|${r.pedido}|${close}`, file: `${process.cwd()}/lab/fx/${r.id}.m4a`, locale: 'pt-BR', speed: 1, close, hints: ['Skyberga', 'Berga', 'Ei Berga', 'Hey Berga'], model: 'novo' })
writeFileSync('/tmp/casos.json', JSON.stringify(cases)); console.log('CASOS', cases.length)
spawnSync(process.env.LAB_ROOT + '/sonda', ['/tmp/casos.json'], { stdio: 'inherit', timeout: 1740000 })
