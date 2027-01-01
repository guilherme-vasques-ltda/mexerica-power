import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const out = process.argv[process.argv.indexOf('--saida') + 1]
mkdirSync(out, { recursive: true })
const site = createServer((_, res) =>
  res
    .writeHead(200, { 'content-type': 'text/html' })
    .end('<!doctype html><title>Tab identity proof</title>'),
)
await new Promise((done, fail) => site.once('error', fail).listen(0, '127.0.0.1', done))
try {
  process.exitCode =
    (await new Promise((done, fail) => {
      const uri = `http://127.0.0.1:${site.address().port}/`
      const args = [
        '-NoProfile',
        '-File',
        join(import.meta.dirname, 'tab-proof.ps1'),
        '-Out',
        join(out, 'tabs.json'),
        '-Uri',
        uri,
      ]
      const child = spawn('pwsh', args, { stdio: 'inherit', timeout: 45_000 })
      child.once('error', fail).once('exit', done)
    })) ?? 1
} finally {
  site.close()
}
