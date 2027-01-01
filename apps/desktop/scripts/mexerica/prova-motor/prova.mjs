import { mkdirSync } from 'node:fs'

mkdirSync(process.argv[process.argv.indexOf('--saida') + 1], { recursive: true })
await import('./edge-read.mjs')
