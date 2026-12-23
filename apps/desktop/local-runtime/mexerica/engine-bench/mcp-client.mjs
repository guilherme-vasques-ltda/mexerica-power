// A minimal MCP stdio client for the Cua Driver (MIT, github.com/trycua/cua): newline-delimited
// JSON-RPC 2.0 over the driver's stdin and stdout, one timeout per call.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const PROTOCOL = '2025-06-18'
/** As the Desktop starts it: the Windows driver lists every tool by name only when told to. */
const ARGS = ['mcp', '--direct', ...(process.platform === 'win32' ? ['--legacy-mcp'] : [])]

/** The driver is gone: it exited, crashed or closed its output. */
export class DriverCrash extends Error {}

export class McpClient {
  #child
  #next = 1
  #pending = new Map()
  #closed = null

  constructor(driver, { args = ARGS, env = process.env } = {}) {
    this.#child = spawn(driver, args, {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...env, CUA_DRIVER_RS_TELEMETRY_ENABLED: '0', CUA_DRIVER_RS_UPDATE_CHECK: '0' },
      windowsHide: true,
    })
    this.#child.on('error', (error) =>
      this.#fail(`driver did not start (${error.code ?? 'error'})`),
    )
    this.#child.on('exit', (code, signal) =>
      this.#fail(`driver exited (${signal ?? `code ${String(code)}`})`),
    )
    this.#child.stdin.on('error', () => this.#fail('driver closed its input'))
    createInterface({ input: this.#child.stdout }).on('line', (line) => this.#receive(line))
  }

  #fail(reason) {
    this.#closed ??= reason
    for (const { reject, timer } of this.#pending.values()) {
      clearTimeout(timer)
      reject(new DriverCrash(this.#closed))
    }
    this.#pending.clear()
  }

  #receive(line) {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    const waiter = this.#pending.get(message?.id)

    if (!waiter) return
    this.#pending.delete(message.id)
    clearTimeout(waiter.timer)
    if (message.error) waiter.reject(new Error(message.error.message ?? 'JSON-RPC error'))
    else waiter.resolve(message.result)
  }

  #send(message) {
    this.#child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }

  request(method, params = {}, timeoutMs = 15_000) {
    if (this.#closed) return Promise.reject(new DriverCrash(this.#closed))
    const id = this.#next++

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new DriverCrash(`${method} timed out after ${String(timeoutMs)} ms`))
      }, timeoutMs)

      this.#pending.set(id, { resolve, reject, timer })
      this.#send({ id, method, params })
    })
  }

  notify(method, params = {}) {
    if (!this.#closed) this.#send({ method, params })
  }

  async initialize(timeoutMs) {
    const result = await this.request(
      'initialize',
      {
        protocolVersion: PROTOCOL,
        capabilities: {},
        clientInfo: { name: 'mexerica-engine-bench', version: '1' },
      },
      timeoutMs,
    )

    this.notify('notifications/initialized')
    return result
  }

  async listTools(timeoutMs) {
    const result = await this.request('tools/list', {}, timeoutMs)

    return (result?.tools ?? []).map((tool) => tool.name)
  }

  callTool(name, args = {}, timeoutMs) {
    return this.request('tools/call', { name, arguments: args }, timeoutMs)
  }

  async close() {
    const child = this.#child

    this.#fail('client closed')
    if (child.exitCode !== null || child.signalCode !== null) return
    child.stdin.end()
    const exited = new Promise((resolve) => child.once('exit', resolve))
    const timer = setTimeout(() => child.kill(), 2000)

    await exited
    clearTimeout(timer)
  }
}

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    const start = text.search(/[[{]/)

    if (start < 0) return undefined
    try {
      return JSON.parse(
        text.slice(start, Math.max(text.lastIndexOf('}'), text.lastIndexOf(']')) + 1),
      )
    } catch {
      return undefined
    }
  }
}

/** A tool result's data: its structuredContent, else JSON inside its text, plus the raw text. */
export function extract(result) {
  const texts = (result?.content ?? [])
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
  const text = texts.join('\n')
  let data = result?.structuredContent

  if (data === undefined || data === null) {
    for (const part of texts) {
      data = parseJson(part)
      if (data !== undefined) break
    }
  }
  return { data: data ?? null, text, isError: result?.isError === true }
}
