import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { test } from 'node:test'

import { PortInspector } from './port-inspector.ts'
import { collectProcPorts, createPortCollector } from './ports-system.ts'

test('missing ss falls back to procfs using an absolute command and fixed arguments', async () => {
  const controller = new AbortController()
  const commands: unknown[][] = []
  const result = await createPortCollector(
    'linux',
    (file, args, signal) => {
      commands.push([file, args, signal])

      return Promise.reject(Object.assign(new Error('missing ss'), { code: 'ENOENT' }))
    },
    () => Promise.resolve({ status: 'partial', rows: [] }),
  )(new Map(), controller.signal)

  assert.deepEqual(commands, [['/usr/bin/ss', ['-H', '-ltnp'], controller.signal]])
  assert.equal(result.status, 'partial')
})

test('Windows times out or rejects malformed PowerShell output, then uses netstat', async () => {
  const argsSeen: string[][] = []
  const collect = createPortCollector('win32', (file, args) => {
    argsSeen.push(args)
    if (file.endsWith('powershell.exe')) return Promise.reject(new Error('timed out'))

    return Promise.resolve(
      'TCP 0.0.0.0:9100 0.0.0.0:0 LISTENING 20\nTCP [::]:9100 [::]:0 LISTENING 20',
    )
  })
  const result = await collect(new Map(), new AbortController().signal)

  assert.deepEqual(argsSeen[0].slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command'])
  assert.match(argsSeen[0][3], /Get-NetTCPConnection -State Listen/)
  assert.deepEqual(argsSeen[1], ['-ano'])
  assert.deepEqual(result.rows.map(({ family }) => family).sort(), ['ipv4', 'ipv6'])
})

test('macOS lsof reports an empty successful scan only for a silent no-match exit', async () => {
  const signal = new AbortController().signal
  const scan = (stdout: string, stderr: string) =>
    createPortCollector('darwin', () =>
      Promise.reject(Object.assign(new Error('lsof exited'), { code: 1, stdout, stderr })),
    )(new Map(), signal)

  assert.deepEqual(await scan('', ''), { status: 'ok', rows: [] })
  assert.deepEqual(await scan('', 'lsof: permission denied'), { status: 'unavailable', rows: [] })
  assert.deepEqual(await scan('p123', ''), { status: 'unavailable', rows: [] })
})

test('unavailable macOS collection never returns an authoritative empty port list', async () => {
  const collect = createPortCollector('darwin', (file, args) => {
    assert.equal(file, '/usr/sbin/lsof')
    assert.deepEqual(args, ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcftn'])

    return Promise.reject(new Error('missing lsof'))
  })

  assert.deepEqual(await collect(new Map(), new AbortController().signal), {
    status: 'unavailable',
    rows: [],
  })
})

test('cache expires after five seconds, shares a capture, and aborts when disposed', async () => {
  let now = 0
  let calls = 0
  let observed: AbortSignal | undefined
  const ports = new PortInspector(
    async (signal) => {
      calls++
      observed = signal
      await Promise.resolve()

      return { capturedAt: now, status: 'ok', rows: [], processes: new Map() }
    },
    () => now,
  )
  const first = ports.list()

  assert.equal(first, ports.list())
  await first
  now = 4_999
  await ports.list()
  assert.equal(calls, 1)
  now = 5_000
  const pending = ports.list()

  ports.dispose()
  assert.ok(observed?.aborted)
  assert.equal((await pending).status, 'unavailable')
  assert.equal((await ports.list()).status, 'unavailable')
  assert.equal(calls, 2)
})

test(
  'Linux procfs finds a live TCP socket by inode without scanning external FDs',
  {
    skip: process.platform !== 'linux',
  },
  async (t) => {
    const server = createServer().listen(0, '127.0.0.1')

    t.after(() => server.close())
    await once(server, 'listening')
    const address = server.address()

    assert.ok(address && typeof address !== 'string')
    const row = {
      pid: process.pid,
      ppid: process.ppid,
      birth: 'fixture',
      bornAt: 0,
      cpuMs: 0,
      name: 'node',
    }
    const capture = await collectProcPorts(new Map([[row.pid, row]]), AbortSignal.timeout(3_000))

    assert.ok(
      capture.rows.some(
        ({ pid, port, inode }) => pid === process.pid && port === address.port && inode,
      ),
    )
  },
)
