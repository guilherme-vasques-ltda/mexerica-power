// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The local socket server and POSIX helper that hand a terminal's $BROWSER URL to the app.
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { terminalBrowserUrl } from '../../shared/mexerica/terminal-links.ts'

const MAX_LINE_BYTES = 8192
const RATE_LIMIT = 5
const RATE_WINDOW_MS = 10_000
const QUOTE = "'\\''"

const shellQuote = (value: string) => `'${value.replaceAll("'", QUOTE)}'`

function helperScript(execPath: string, openCjs: string): string {
  return `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${shellQuote(execPath)} ${shellQuote(openCjs)} "$@"\n`
}

function openCjsSource(socketPath: string): string {
  return `'use strict'
const fs = require('node:fs')
const net = require('node:net')
const arg = process.argv[2]

if (process.argv.length !== 3) process.exit(2)
if (/^[\\x21-\\x7e]+$/.test(arg)) {
  try { fs.writeSync(1, arg + '\\n') } catch {}
}

const socket = net.connect(${JSON.stringify(socketPath)})
let buffer = ''
let finished = false
const finish = (code) => {
  if (finished) return
  finished = true
  clearTimeout(timer)
  process.exit(code)
}
const timer = setTimeout(() => finish(1), 3000)

socket.setEncoding('utf8')
socket.on('connect', () => {
  socket.write(JSON.stringify({ token: process.env.MEXERICA_TERMINAL_BROWSER_TOKEN, url: arg }) + '\\n')
})
socket.on('data', (chunk) => {
  buffer += chunk
  const newline = buffer.indexOf('\\n')
  if (newline === -1) return
  let ok = false
  try { ok = JSON.parse(buffer.slice(0, newline)).ok === true } catch {}
  socket.end()
  finish(ok ? 0 : 1)
})
socket.on('error', () => finish(1))
socket.on('close', () => finish(1))
`
}

export type TerminalBrowserServer = {
  dir: string
  socketPath: string
  helperPath: string
  ready: Promise<void>
  register: (onOpen: (url: string) => boolean) => string
  unregister: (token: string) => void
  close: () => void
}

/** Starts the socket server and writes the helper script into a private temp folder. */
export function startTerminalBrowserServer(
  now: () => number = Date.now,
  tmpBase = os.tmpdir(),
): TerminalBrowserServer {
  const dir = mkdtempSync(path.join(tmpBase, 'mexerica-tb-'))

  chmodSync(dir, 0o700)
  const socketPath = path.join(dir, 'browser.sock')

  if (Buffer.byteLength(socketPath) > 100) {
    rmSync(dir, { recursive: true, force: true })
    throw new Error('The terminal browser socket path is too long.')
  }
  const openCjs = path.join(dir, 'open.cjs')
  const helperPath = path.join(dir, 'open')

  writeFileSync(openCjs, openCjsSource(socketPath), { mode: 0o600 })
  writeFileSync(helperPath, helperScript(process.execPath, openCjs), { mode: 0o700 })
  chmodSync(helperPath, 0o700)
  const handlers = new Map<string, (url: string) => boolean>()
  const openedAt = new Map<string, number[]>()
  let closed = false

  const handle = (line: string, reply: (ok: boolean) => void) => {
    let parsed: { token?: unknown; url?: unknown }

    try {
      parsed = JSON.parse(line) as { token?: unknown; url?: unknown }
    } catch {
      return reply(false)
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return reply(false)
    const token = typeof parsed.token === 'string' ? parsed.token : ''
    const onOpen = handlers.get(token)

    if (!onOpen) return reply(false)
    const url = terminalBrowserUrl(parsed.url)

    if (!url) return reply(false)
    const at = now()
    const recent = (openedAt.get(token) ?? []).filter((time) => at - time < RATE_WINDOW_MS)

    if (recent.length >= RATE_LIMIT) {
      openedAt.set(token, recent)

      return reply(false)
    }
    recent.push(at)
    openedAt.set(token, recent)
    let ok: boolean

    try {
      ok = onOpen(url)
    } catch {
      ok = false
    }
    reply(ok)
  }

  const server = createServer((socket) => {
    let data = ''
    let replied = false
    const reply = (ok: boolean) => {
      if (replied) return
      replied = true
      socket.end(`${JSON.stringify({ ok })}\n`)
    }

    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      try {
        if (replied) return
        data += chunk
        const newline = data.indexOf('\n')

        if (newline === -1) {
          if (Buffer.byteLength(data) > MAX_LINE_BYTES) {
            reply(false)
            socket.destroy()
          }

          return
        }
        if (Buffer.byteLength(data.slice(0, newline)) > MAX_LINE_BYTES) return reply(false)
        handle(data.slice(0, newline), reply)
      } catch {
        reply(false)
        socket.destroy()
      }
    })
    socket.on('error', () => {
      replied = true
      socket.destroy()
    })
  })

  const ready = new Promise<void>((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })

  ready.catch(() => undefined)
  server.listen(socketPath)

  return {
    dir,
    socketPath,
    helperPath,
    ready,
    register: (onOpen) => {
      const token = randomBytes(32).toString('hex')

      if (!closed) handlers.set(token, onOpen)

      return token
    },
    unregister: (token) => {
      handlers.delete(token)
      openedAt.delete(token)
    },
    close: () => {
      if (closed) return
      closed = true
      handlers.clear()
      openedAt.clear()
      if (server.listening) server.close()
      else
        void ready.then(
          () => server.close(),
          () => undefined,
        )
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // The temp folder is already gone.
      }
    },
  }
}
