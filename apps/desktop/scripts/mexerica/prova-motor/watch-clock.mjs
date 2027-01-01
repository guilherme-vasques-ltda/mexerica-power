import { readFileSync, writeFileSync } from 'node:fs'

const path = 'apps/desktop/electron/main/mexerica/skyberga/watch/watch.ts'
const source = readFileSync(path, 'utf8')
const defaults = '  now = Date.now,\n  monotonic = () => performance.now(),'
const boundary = "      if (!valid()) return\n      if (reply.kind === 'closed')"
if ([defaults, boundary].some((anchor) => source.split(anchor).length !== 2))
  throw new Error('Clock injection sites changed')
const clock = `  now = () => Date.now() + proofClockOffset(),
  monotonic = () => performance.now() + proofClockOffset(),`
const seam = `      const clockFile = process.env.WATCH_PROOF_CLOCK_FILE
      if (clockFile && existsSync(clockFile + '.hold') && reply.kind === 'text' &&
          reply.lines.includes('Exportação concluída')) {
        writeFileSync(clockFile + '.reading', '1')
        const realUntil = Date.now() + 6000
        while (existsSync(clockFile + '.hold') && Date.now() < realUntil)
          await new Promise((done) => setTimeout(done, 40))
      }
`
const helper = `
function proofClockOffset() {
  const file = process.env.WATCH_PROOF_CLOCK_FILE
  return file ? Number(readFileSync(file, 'utf8')) : 0
}
`
writeFileSync(
  path,
  `import { existsSync, readFileSync, writeFileSync } from 'node:fs'\n${source.replace(defaults, clock).replace(boundary, seam + boundary)}\n${helper}`,
)
