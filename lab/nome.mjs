import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const [part, of] = readFileSync('lab/parte', 'utf8').trim().split('/').map(Number), H = 'https://huggingface.co/datasets/'
execFileSync('/bin/bash', ['-c', `set -e; mkdir -p /tmp/neg; cd /tmp/neg; curl -fsSL ${H}fsicoli/common_voice_22_0/resolve/ae911de250fe9375d08e2daa2105b671d659d446/audio/pt/test/pt_test_0.tar | tar x; curl -fsSL ${H}google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/pt_br/audio/test.tar.gz | tar xz`], { stdio: 'inherit' })
const all = ['pt_test_0', 'test'].flatMap((d) => readdirSync('/tmp/neg/' + d).sort().map((f) => `/tmp/neg/${d}/${f}`))
const pick = all.filter((_, i) => i % of === part)
console.log('ARQUIVOS', all.length, 'PARTE', pick.length)
writeFileSync('/tmp/casos.json', JSON.stringify(pick.map((file) => ({ id: file.split('/').pop(), file, locale: 'pt-BR', speed: 10, hints: ['Berga', 'Ei Berga', 'Hey Berga', 'Skyberga'], model: 'novo' }))))
spawnSync(process.env.LAB_ROOT + '/sonda', ['/tmp/casos.json'], { stdio: 'inherit', timeout: 1740000 })
