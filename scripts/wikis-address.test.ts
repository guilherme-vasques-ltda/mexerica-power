import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import type { AddressInfo } from 'node:net'

test('a failure of the Wikis proof does not print the address of the test server', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'prova-wikis-'))
  const server = createServer((request, response) => {
    if (request.url === '/health/ready') response.end()
    else response.writeHead(500).end(`getaddrinfo ENOTFOUND ${String(request.headers.host)}`)
  }).listen(0, 'localhost')

  t.after(() => {
    server.close()
    rmSync(folder, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const address = `http://localhost:${String((server.address() as AddressInfo).port)}`
  const script = fileURLToPath(new URL('e2e/wikis-app.ts', import.meta.url))
  const child = spawn(process.execPath, [
    '--experimental-strip-types',
    script,
    ...['--app', 'none', '--servidor', address, '--saida', folder],
  ])
  let printed = ''

  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (data: Buffer) => {
      printed += data.toString()
    })
  const [code] = (await once(child, 'close')) as [number]

  assert.equal(code, 1)
  assert.match(printed, /ENOTFOUND \*\*\*/u)
  assert.doesNotMatch(printed, /localhost/u)
})
