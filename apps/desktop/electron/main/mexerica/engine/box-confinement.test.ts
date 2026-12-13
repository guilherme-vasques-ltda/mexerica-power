import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { testBoxGuard as artifact } from './test-box-guard.ts'

import type { TestContext } from 'node:test'

const skip = process.platform !== 'linux' && 'The Box process policy requires Linux seccomp.'
const idle = `
  if (process.argv[2] === 'protect') {
    const guard = require(process.argv[1])
    if (guard.protectHost() !== true || guard.checkHost() !== true) process.exit(2)
  }
  process.send('ready')
  process.on('message', () => {})
`

async function start(t: TestContext, program: string, args: string[], preload?: string) {
  const child = spawn(process.execPath, ['-e', program, ...args], {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    env: {
      UV_USE_IO_URING: '0',
      ...(preload && { LD_PRELOAD: preload, MEXERICA_BOX_PI_BOOTSTRAP: '1' }),
    },
  })

  t.after(() => child.kill())

  return child
}

test('same-UID parent cannot open protected synthetic process resources', { skip }, async (t) => {
  assert.ok(artifact)

  for (const mode of ['baseline', 'protect']) {
    const child = await start(t, idle, [artifact, mode])

    const [message] = await once(child, 'message', { signal: AbortSignal.timeout(5000) })

    assert.equal(message, 'ready')
    for (const resource of ['mem', 'environ']) {
      const probe = () => closeSync(openSync(`/proc/${child.pid}/${resource}`, 'r'))

      if (mode === 'baseline') probe()
      else assert.throws(probe, { code: 'EACCES' })
    }
    child.kill()
  }
})

test(
  'Pi confinement denies file and Unix socket access, including async filesystem threads',
  { skip },
  async (t) => {
    assert.ok(artifact)
    const root = mkdtempSync(join(tmpdir(), 'bx-'))
    const fixture = join(root, 'fixture')
    const socket = join(root, 'bus.sock')
    const server = createServer((peer) => {
      peer.destroy()
      assert.fail('confined process reached the synthetic bus')
    })

    t.after(() => {
      server.close()
      rmSync(root, { force: true, recursive: true })
    })
    writeFileSync(fixture, '')
    await new Promise<void>((resolve) => server.listen(socket, resolve))

    const child = await start(
      t,
      `
    const assert = require('node:assert/strict')
    const fs = require('node:fs')
    const net = require('node:net')
    const { once } = require('node:events')
    const [guard, fixture, socket] = process.argv.slice(1)
    ;(async () => {
      await (await fs.promises.open(fixture, 'r')).close()
      assert.equal(require(guard).confinePi(), true)
      assert.throws(() => fs.openSync(fixture, 'r'), { code: 'EPERM' })
      assert.throws(() => fs.unlinkSync(fixture), { code: 'EPERM' })
      await assert.rejects(fs.promises.open(fixture, 'r'), { code: 'EPERM' })
      const connection = net.createConnection(socket)
      await once(connection, 'close').catch((error) => assert.equal(error.code, 'EPERM'))
      process.send('passed')
    })().catch((error) => { console.error(error); process.exit(1) })
  `,
      [artifact, fixture, socket],
      artifact,
    )

    const [message] = await once(child, 'message', { signal: AbortSignal.timeout(5000) })

    assert.equal(message, 'passed')
  },
)
