import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, mock, test } from 'node:test'

import { terminalBrowserUrl } from '../../shared/mexerica/terminal-links.ts'

import { startTerminalBrowserServer } from './terminal-browser-server.ts'

const userData = mkdtempSync(path.join(os.tmpdir(), 'mexerica-terminal-links-'))

mock.module('electron', {
  namedExports: {
    app: { getPath: () => userData },
    BrowserWindow: { fromWebContents: () => null },
  },
})

const { readTerminalLinksEnabled, terminalBrowserEnv, writeTerminalLinksEnabled } =
  await import('./terminal-browser.ts')
const { terminalBrowserChannels, terminalBrowserSupported } =
  await import('./terminal-browser-channels.ts')

after(() => rmSync(userData, { recursive: true, force: true }))

test('terminalBrowserUrl accepts only plain http and https URLs', () => {
  assert.equal(terminalBrowserUrl('http://localhost:3000'), 'http://localhost:3000/')
  assert.equal(terminalBrowserUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1')
  for (const bad of [
    'file:///etc/passwd',
    // eslint-disable-next-line no-script-url -- refused by the URL check under test
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://example.com/file',
    'http://example.com/\r\nInjected: yes',
    'http://example.com/\u0000',
    'http://example.com/\u0085',
    'http://example.com/a b',
    'http://user:pass@example.com/',
    'http://user@example.com/',
    `https://example.com/${'a'.repeat(4097)}`,
    '',
    null,
    undefined,
    42,
    { href: 'https://example.com' },
  ])
    assert.equal(terminalBrowserUrl(bad), null, `should reject ${String(bad)}`)
})

test('terminal link channels report support only off Windows', () => {
  assert.equal(terminalBrowserSupported('win32'), false)
  assert.equal(terminalBrowserSupported('linux'), true)
  assert.equal(terminalBrowserSupported('darwin'), true)
  const foreign = { senderFrame: null } as never

  assert.deepEqual(terminalBrowserChannels['mexerica:terminal-links:get'](foreign), {
    enabled: false,
    supported: false,
  })
  assert.deepEqual(terminalBrowserChannels['mexerica:terminal-links:set'](foreign, true), {
    enabled: false,
    supported: false,
  })
})

test('terminalBrowserEnv injects only when BROWSER is absent', () => {
  const options = {
    enabled: true,
    platform: 'linux' as const,
    helperPath: '/home/person/mexerica-tb-1/open',
    token: 'abc',
  }

  assert.deepEqual(terminalBrowserEnv({}, options), {
    BROWSER: '/home/person/mexerica-tb-1/open',
    MEXERICA_TERMINAL_BROWSER_TOKEN: 'abc',
  })
  assert.deepEqual(terminalBrowserEnv({}, { ...options, platform: 'darwin' }), {
    BROWSER: '/home/person/mexerica-tb-1/open',
    MEXERICA_TERMINAL_BROWSER_TOKEN: 'abc',
  })
  assert.deepEqual(terminalBrowserEnv({ BROWSER: '/usr/bin/firefox' }, options), {})
  assert.deepEqual(terminalBrowserEnv({ BROWSER: '' }, options), {})
  assert.deepEqual(terminalBrowserEnv({}, { ...options, platform: 'win32' }), {})
  assert.deepEqual(terminalBrowserEnv({}, { ...options, enabled: false }), {})
  assert.deepEqual(terminalBrowserEnv({}, { ...options, helperPath: undefined }), {})
  assert.deepEqual(terminalBrowserEnv({}, { ...options, helperPath: '/home/person/a b/open' }), {})
  assert.deepEqual(terminalBrowserEnv({}, { ...options, helperPath: '/home/person/a:b/open' }), {})
})

test('the preference defaults to on, persists, and tolerates invalid files', () => {
  rmSync(path.join(userData, 'terminal-links.json'), { force: true })
  assert.equal(readTerminalLinksEnabled(), true)
  writeTerminalLinksEnabled(false)
  assert.equal(readTerminalLinksEnabled(), false)
  assert.deepEqual(JSON.parse(readFileSync(path.join(userData, 'terminal-links.json'), 'utf8')), {
    enabled: false,
  })
  writeFileSync(path.join(userData, 'terminal-links.json'), '{not json')
  assert.equal(readTerminalLinksEnabled(), true)
  writeFileSync(path.join(userData, 'terminal-links.json'), JSON.stringify({ enabled: 'no' }))
  assert.equal(readTerminalLinksEnabled(), true)
  writeTerminalLinksEnabled(true)
  assert.equal(readTerminalLinksEnabled(), true)
})

const sendLine = (socketPath: string, payload: string) =>
  new Promise<string>((resolve, reject) => {
    const socket = net.connect(socketPath)
    let data = ''

    socket.setEncoding('utf8')
    socket.on('connect', () => socket.write(`${payload}\n`))
    socket.on('data', (chunk: string) => {
      data += chunk
    })
    socket.on('end', () => resolve(data))
    socket.on('error', reject)
  })

const runHelper = (helperPath: string, args: string[], env: Record<string, string>) =>
  new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(helperPath, args, { env: { ...process.env, ...env } })
    let stdout = ''
    let stderr = ''

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('close', (code) => resolve({ code, stdout, stderr }))
    child.on('error', () => resolve({ code: 1, stdout, stderr }))
  })

test('server round-trip validates token, URL and rate limit', async () => {
  let now = 1000
  const server = startTerminalBrowserServer(() => now)

  try {
    const calls: string[] = []
    const token = server.register((url) => {
      calls.push(url)

      return true
    })

    await server.ready
    const reply = async (tokenValue: unknown, url: unknown) =>
      JSON.parse(await sendLine(server.socketPath, JSON.stringify({ token: tokenValue, url }))) as {
        ok: boolean
      }

    assert.deepEqual(await reply(token, 'http://localhost:3000/start'), { ok: true })
    assert.deepEqual(calls, ['http://localhost:3000/start'])
    assert.deepEqual(await reply('unknown-token', 'http://localhost:3000/'), { ok: false })
    assert.deepEqual(await reply(token, 'file:///etc/passwd'), { ok: false })
    assert.deepEqual(await reply(token, 'http://example.com/a b'), { ok: false })
    assert.equal(calls.length, 1)

    for (let i = 0; i < 4; i++) {
      assert.deepEqual(await reply(token, `https://example.com/${i}`), { ok: true })
    }
    assert.equal(calls.length, 5)
    assert.deepEqual(await reply(token, 'https://example.com/6'), { ok: false })
    assert.equal(calls.length, 5)
    now += 10_001
    assert.deepEqual(await reply(token, 'https://example.com/7'), { ok: true })
    assert.equal(calls.length, 6)
  } finally {
    server.close()
  }
  assert.equal(existsSync(server.dir), false)
})

test('server rejects malformed requests and keeps running', async () => {
  const server = startTerminalBrowserServer()

  try {
    const token = server.register(() => true)

    await server.ready
    for (const line of ['null', '[]', '42', '"x"', '{}', '{not json']) {
      assert.deepEqual(JSON.parse(await sendLine(server.socketPath, line)), { ok: false })
    }
    const valid = JSON.stringify({ token, url: 'https://example.com/ok' })

    assert.deepEqual(JSON.parse(await sendLine(server.socketPath, valid)), { ok: true })
  } finally {
    server.close()
  }
})

test('a socket path over the Unix limit fails cleanly', () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'mexerica-tb-long-'))
  const nested = path.join(base, 'x'.repeat(90))

  try {
    mkdirSync(nested)
    assert.throws(() => startTerminalBrowserServer(Date.now, nested))
    assert.deepEqual(readdirSync(nested), [])
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('the generated helper delivers the URL and prints it, and fails for unknown tokens', async () => {
  const server = startTerminalBrowserServer()

  try {
    const received: string[] = []
    const token = server.register((url) => {
      received.push(url)

      return true
    })

    await server.ready
    const ok = await runHelper(server.helperPath, ['http://localhost:3000'], {
      MEXERICA_TERMINAL_BROWSER_TOKEN: token,
    })

    assert.equal(ok.code, 0, ok.stderr)
    assert.equal(ok.stdout, 'http://localhost:3000\n')
    assert.deepEqual(received, ['http://localhost:3000/'])

    const unknown = await runHelper(server.helperPath, ['http://localhost:3000'], {
      MEXERICA_TERMINAL_BROWSER_TOKEN: 'not-registered',
    })

    assert.equal(unknown.code, 1)
    assert.equal(unknown.stdout, 'http://localhost:3000\n')
    assert.equal(received.length, 1)

    for (const bad of ['http://localhost:3000/\x1b[31m', 'http://localhost:3000/\x07']) {
      const silent = await runHelper(server.helperPath, [bad], {
        MEXERICA_TERMINAL_BROWSER_TOKEN: token,
      })

      assert.equal(silent.code, 1)
      assert.equal(silent.stdout, '')
    }
    assert.equal(received.length, 1)

    server.unregister(token)
    const closed = await runHelper(server.helperPath, ['http://localhost:3000'], {
      MEXERICA_TERMINAL_BROWSER_TOKEN: token,
    })

    assert.equal(closed.code, 1)
    assert.equal(closed.stdout, 'http://localhost:3000\n')

    const noArgs = await runHelper(server.helperPath, [], {
      MEXERICA_TERMINAL_BROWSER_TOKEN: token,
    })

    assert.equal(noArgs.code, 2)
  } finally {
    server.close()
  }
})
