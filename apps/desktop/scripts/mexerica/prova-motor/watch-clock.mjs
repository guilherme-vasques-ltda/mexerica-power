import { readFileSync, writeFileSync } from 'node:fs'

const path = 'apps/desktop/electron/main/mexerica/skyberga/watch/watch.ts'
const source = readFileSync(path, 'utf8')
const defaults = '  now = Date.now,'
if (source.split(defaults).length !== 2) throw new Error('Clock injection site changed')
const clock = `  now = () => {
    const file = process.env.WATCH_PROOF_CLOCK_FILE
    return Date.now() + (file ? Number(readFileSync(file, 'utf8')) : 0)
  },`
writeFileSync(path, `import { readFileSync } from 'node:fs'\n${source.replace(defaults, clock)}`)
