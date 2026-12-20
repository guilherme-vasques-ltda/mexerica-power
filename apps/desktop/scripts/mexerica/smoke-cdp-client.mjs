// SPDX-License-Identifier: Apache-2.0
import { get } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

export const LOOPBACK = '127.0.0.1'
const HTTP_LIMIT = 256 * 1024
const MESSAGE_LIMIT = 1024 * 1024

export function remaining(deadline, cap = Infinity) {
  const time = Math.min(cap, Math.ceil(deadline - performance.now()))
  if (time <= 0) throw new Error('Smoke deadline exceeded')
  return time
}

function isPackagedPage(target) {
  if (target?.type !== 'page' || typeof target.url !== 'string') return false
  return /^app:\/\/\.\/index\.html(?:[?#]|$)/u.test(target.url)
}

function debuggerUrl(value, port) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('Invalid renderer WebSocket address')
  }
  if (
    url.protocol !== 'ws:' ||
    url.hostname !== LOOPBACK ||
    Number(url.port || 80) !== port ||
    !/^\/devtools\/page\/[\w-]+$/u.test(url.pathname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Invalid renderer WebSocket address')
  }
  return url.href
}

function listTargets({ port, deadline, signal }) {
  const timeout = remaining(deadline, 1000)
  return new Promise((resolve, reject) => {
    const request = get(
      { hostname: LOOPBACK, port, path: '/json/list', signal, agent: false },
      (res) => {
        res.once('error', reject)
        if (res.statusCode !== 200) {
          request.destroy(new Error('Unexpected HTTP status from CDP discovery'))
          return
        }
        let size = 0
        const chunks = []
        res.on('data', (chunk) => {
          size += chunk.length
          if (size > HTTP_LIMIT) request.destroy(new Error('CDP discovery payload too large'))
          else chunks.push(chunk)
        })
        res.once('end', () => {
          try {
            const targets = JSON.parse(Buffer.concat(chunks).toString())
            if (!Array.isArray(targets)) throw new Error('Not an array')
            resolve(targets)
          } catch {
            reject(new Error('Invalid CDP discovery JSON'))
          }
        })
      },
    )
    const timer = setTimeout(
      () => request.destroy(new Error('CDP discovery HTTP timed out')),
      timeout,
    )
    request.once('error', reject)
    request.once('close', () => clearTimeout(timer))
  })
}

export async function discoverRenderer(options) {
  const { port, deadline, signal } = options
  for (;;) {
    signal?.throwIfAborted()
    const targets = await listTargets(options).catch((error) => {
      if (error.code === 'ECONNREFUSED') return []
      throw error
    })
    const pages = targets.filter(isPackagedPage)
    if (pages.length > 1) throw new Error('Multiple packaged renderer targets')
    if (pages.length === 1) {
      const page = pages[0]
      const address = debuggerUrl(page.webSocketDebuggerUrl, port)
      if (new URL(address).pathname !== `/devtools/page/${page.id}`) {
        throw new Error('Renderer WebSocket does not identify the selected page')
      }
      return address
    }
    await delay(remaining(deadline, 200), undefined, { signal })
  }
}

// A dedicated native HTTP upgrade lets us destroy the socket on any deadline.
// The global WebSocket dispatcher can reconnect an idle socket after an aborted upgrade.
function upgradeTransport() {
  let request
  let transport

  return {
    dispatch({ origin, path, headers }, handler) {
      request = get(new URL(path, origin), {
        headers: { ...headers, Connection: 'Upgrade', Upgrade: 'websocket' },
        agent: false,
      })
      request.once('error', (error) => handler.onError(error))
      request.once('response', () =>
        request.destroy(new Error('CDP refused the WebSocket upgrade')),
      )
      request.once('upgrade', (response, socket, head) => {
        transport = socket
        if (head.length) socket.unshift(head)
        handler.onUpgrade(
          response.statusCode,
          response.rawHeaders.map((value) => Buffer.from(value)),
          socket,
        )
      })
      handler.onConnect(() => request.destroy())
      return true
    },
    close() {
      request?.destroy()
      transport?.destroy()
    },
  }
}

export async function connectCdp({ url, port, deadline, signal, commandTimeout = 5000 }) {
  const address = debuggerUrl(url, port)
  const timeout = remaining(deadline, 5000)
  signal?.throwIfAborted()
  const dispatcher = upgradeTransport()
  const socket = new globalThis.WebSocket(address, { dispatcher })
  const pending = new Map()
  const handlers = new Set()
  let id = 0
  let closed
  let resolveOpen
  let rejectOpen
  const opening = new Promise((resolve, reject) => {
    resolveOpen = resolve
    rejectOpen = reject
  })

  function close(reason = new Error('CDP connection closed')) {
    if (closed) return
    closed = reason
    clearTimeout(timer)
    rejectOpen(reason)
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer)
      reject(reason)
    }
    pending.clear()
    handlers.clear()
    signal?.removeEventListener('abort', abort)
    socket.removeEventListener('open', onOpen)
    socket.removeEventListener('close', onDisconnect)
    socket.removeEventListener('error', onDisconnect)
    socket.removeEventListener('message', onMessage)
    socket.close()
    dispatcher.close()
  }

  function abort() {
    close(signal.reason)
  }

  function onOpen() {
    clearTimeout(timer)
    resolveOpen()
  }

  function onDisconnect() {
    close(new Error('CDP WebSocket disconnected'))
  }

  function onMessage({ data }) {
    try {
      if (typeof data !== 'string' || Buffer.byteLength(data) > MESSAGE_LIMIT) {
        throw new Error('Invalid CDP WebSocket payload')
      }
      const message = JSON.parse(data)
      if (message.id === undefined) {
        for (const handler of handlers) handler(message)
        return
      }
      const command = pending.get(message.id)
      if (!command) return
      pending.delete(message.id)
      clearTimeout(command.timer)
      if (message.error) command.reject(new Error(`CDP rejected ${command.method}`))
      else command.resolve(message.result)
    } catch {
      close(new Error('Invalid CDP WebSocket message'))
    }
  }

  const timer = setTimeout(() => close(new Error('CDP WebSocket handshake timed out')), timeout)
  socket.addEventListener('open', onOpen, { once: true })
  socket.addEventListener('error', onDisconnect)
  socket.addEventListener('close', onDisconnect)
  socket.addEventListener('message', onMessage)
  signal?.addEventListener('abort', abort, { once: true })
  await opening

  return {
    async send(method, params) {
      if (closed) throw closed
      const commandId = ++id
      const timeout = remaining(deadline, commandTimeout)
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(commandId)
          reject(new Error(`CDP command timed out (${method})`))
        }, timeout)
        pending.set(commandId, { method, timer, resolve, reject })
        try {
          socket.send(JSON.stringify({ id: commandId, method, params }))
        } catch {
          onDisconnect()
        }
      })
    },
    onEvent(handler) {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    assertOpen() {
      if (closed) throw closed
    },
    close,
  }
}
