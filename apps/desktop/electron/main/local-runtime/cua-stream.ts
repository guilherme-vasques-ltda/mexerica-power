// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { brandText } from '../../../src/mexerica/brand.ts'
import { availableRuntimeProgram } from '../../mexerica/cli-host-paths.ts'
import { cuaCallPolicy } from '../../mexerica/cua-policy.ts'

import { CUA_PLUGIN_CACHE } from './agent-home.ts'
import { CuaHost, codexHome, failed } from './cua-host.ts'
import { LocalExecStream } from './exec-stream.ts'

import type { CuaCallPolicy } from '../../mexerica/cua-policy.ts'
import type { CuaCall, CuaElicitation, CuaToolResult, ServerConfig } from './cua-host.ts'
import type { SocketEvent, SocketLike } from './tunnel-client.ts'

type Listener = (event: SocketEvent) => void

const hosts = new Map<string, CuaHost>()

/** Computer Use only answers a `cua_repl` whose parent is a trusted OpenAI process (#3838). */
const UNDER_CODEX = [
  'sandbox',
  '-c',
  'sandbox_mode="danger-full-access"',
  '-c',
  'shell_environment_policy.inherit="all"',
  '--',
]

/** The newest `cua_repl` server the Codex App installed, or null without the App. */
export function cuaServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig | null {
  const root = path.join(codexHome(env), CUA_PLUGIN_CACHE)

  try {
    const [version] = readdirSync(root).sort((a, b) =>
      b.localeCompare(a, undefined, { numeric: true }),
    )
    const manifest = JSON.parse(readFileSync(path.join(root, version, '.mcp.json'), 'utf8')) as {
      mcpServers?: { cua_repl?: Partial<ServerConfig> & { enabled?: boolean } }
    }
    const server = manifest.mcpServers?.cua_repl

    if (!server?.command || server.enabled === false || !existsSync(server.command)) return null
    const vars = server.env ?? {}
    const args = server.args ?? []
    const codex = vars.CODEX_CLI_PATH

    return codex && existsSync(codex)
      ? { command: codex, args: [...UNDER_CODEX, server.command, ...args], env: vars }
      : { command: server.command, args, env: vars }
  } catch {
    return null
  }
}

/**
 * The Cua Driver (MIT, github.com/trycua/cua) the bundle ships, pinned in prepare.mjs. Under
 * Desktop it runs embedded, so macOS answers it with the app's own Screen Recording and
 * Accessibility grants; under the CLI it uses whatever process macOS holds responsible for the
 * CLI (its terminal, or its own runtime under launchd), like the commands local_exec runs.
 * Windows grants no such thing, so the driver there is never embedded.
 */
export function cuaDriverConfig(
  bundleRoot: string,
  embedded: boolean,
  platform = process.platform,
): ServerConfig | null {
  const command = availableRuntimeProgram(
    bundleRoot,
    platform === 'win32' ? 'cua-driver.exe' : 'cua-driver',
  )

  if (!command) return null

  return {
    command,
    args: ['mcp', '--direct', ...(embedded ? ['--embedded'] : [])],
    env: {
      ...(embedded ? { CUA_DRIVER_EMBEDDED: '1' } : {}),
      // The bundle pins its version, and nothing leaves this computer on the driver's behalf.
      CUA_DRIVER_RS_TELEMETRY_ENABLED: '0',
      CUA_DRIVER_RS_UPDATE_CHECK: '0',
    },
  }
}

/** Below the tunnel's 8 MiB frame payload, leaving room for its JSON escaping. */
export const CUA_RESULT_MAX_CHARS = 6 * 1024 * 1024

/** A result too large for one frame keeps its text and explains the dropped images. */
export function fitFrame(result: CuaToolResult): CuaToolResult {
  const size = JSON.stringify(result).length

  if (size <= CUA_RESULT_MAX_CHARS) return result
  const text = result.content.filter((part) => (part as { type?: string }).type !== 'image')
  const images = result.content.length - text.length

  if (JSON.stringify(text).length > CUA_RESULT_MAX_CHARS)
    return failed('The result was too large to send. Read a smaller part of the UI.')

  return {
    ...result,
    content: [
      ...text,
      {
        type: 'text',
        text: `The result was ${(size / 1024 / 1024).toFixed(1)} MB, too large to send, so its ${images} screenshot(s) were dropped. Take fewer screenshots per call, or capture a single window or a smaller region.`,
      },
    ],
  }
}

/**
 * One `local_cua` call on the device tunnel. The backend sends the call, then
 * answers each approval prompt this stream forwards; the result closes it.
 */
export class LocalCuaStream implements SocketLike {
  readyState = 0
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly abort = new AbortController()
  private readonly replies = new Map<string, (accept: boolean) => void>()
  private started = false

  private readonly deps: {
    /** The Mac-side standing-access re-check (MEP-393); absent refuses every call. */
    gate?: CuaGate
    /** The Codex App's `cua_repl`, which runs `code`. */
    config: () => ServerConfig | null
    /** The bundled Cua Driver, which runs `tool`. */
    driver: () => ServerConfig | null
    host: (key: string, session: string, config: ServerConfig) => CuaHost
    policy: CuaCallPolicy // Mexerica's computer-side guard (MEP-712), never absent
  }

  constructor(deps: Partial<LocalCuaStream['deps']> = {}) {
    this.deps = {
      config: () => cuaServerConfig(),
      driver: () => null,
      host: (key, session, config) => {
        const host: CuaHost = new CuaHost(session, config, () => {
          if (hosts.get(key) === host) hosts.delete(key)
        })

        return host
      },
      ...deps,
      policy: deps.policy ?? cuaCallPolicy(),
    }
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set<Listener>()

    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  send(data: string): void {
    if (this.readyState !== 1) return
    let message: { t?: string; id?: string; accept?: boolean } & Partial<CuaCall>

    try {
      message = JSON.parse(data) as typeof message
    } catch {
      return
    }
    if (message.t === 'elicit-reply' && message.id) {
      this.replies.get(message.id)?.(message.accept === true)
      this.replies.delete(message.id)

      return
    }
    if (message.t !== 'call' || this.started || !message.session || !message.turn) return
    this.started = true
    void this.run(message as CuaCall).then((result) => {
      if (this.readyState !== 1) return
      this.emit('message', { data: JSON.stringify({ t: 'result', result: fitFrame(result) }) })
      this.close()
    })
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.abort.abort()
    for (const reply of this.replies.values()) reply(false)
    this.replies.clear()
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private async run(call: CuaCall): Promise<CuaToolResult> {
    // The final word is this computer's (MEP-393): the kind must be switched
    // on here and nobody may hold the screen, whatever the server decided.
    // Re-checked at every step of a run: the human hold landing mid-call (or
    // the emergency stop) aborts what is in flight, not only the next call.
    const kind = callAccessKind(call)
    const chat = call.approvedInChat === true

    if (!this.deps.gate?.(kind, chat))
      return failed('Computer access is off on this computer, so nothing ran.')
    const verdict = await this.deps.policy(call)

    if (!verdict.allow) return failed(verdict.reason)
    const veto = setInterval(() => {
      if (!this.deps.gate?.(kind, chat)) this.abort.abort()
    }, 250)

    veto.unref?.()

    const config = call.tool ? this.deps.driver() : this.deps.config()

    if (!config)
      return failed(
        call.tool
          ? brandText('This Nuphos build has no Cua Driver. Update Nuphos on this computer.')
          : 'The ChatGPT/Codex App’s Computer Use is not installed on this computer. Call a Cua Driver tool with `tool` instead.',
      )
    const key = `${call.tool ? 'driver' : 'codex'}:${call.session}`
    let host = hosts.get(key)

    if (!host) {
      host = this.deps.host(key, call.session, config)
      hosts.set(key, host)
    }
    const elicit = (request: CuaElicitation) =>
      new Promise<boolean>((resolve) => {
        if (this.readyState !== 1) {
          resolve(false)

          return
        }
        const id = randomUUID()

        this.replies.set(id, resolve)
        this.emit('message', { data: JSON.stringify({ t: 'elicit', id, ...request }) })
      })

    try {
      return await host.run(call, this.abort.signal, elicit)
    } catch (error) {
      return failed(error instanceof Error ? error.message : String(error))
    } finally {
      clearInterval(veto)
    }
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}

/**
 * The Mac-side re-check (MEP-393): a call runs only when its kind is switched
 * on on this computer and no person holds the screen from their phone.
 * `gate` is installed by the host (Desktop or CLI); without one, nothing runs.
 */
export type CuaGate = (kind: 'screen' | 'apps', approvedInChat?: boolean) => boolean

export function callAccessKind(call: { computerAccess?: unknown }): 'screen' | 'apps' {
  return call.computerAccess === 'screen' ? 'screen' : 'apps'
}

/**
 * Tool streams a device tunnel serves; Computer Use where the bundle ships a driver, a Mac or a
 * Windows computer (#5269). Desktop passes `ask`, which raises macOS's prompt for the grants its
 * embedded driver needs; the CLI's driver asks for its own. Windows asks for neither.
 */
export const localToolStreams = (
  bundleRoot: string,
  ask?: () => void,
  platform = process.platform,
  gate?: CuaGate,
  terminalGate?: (approvedInChat: boolean) => boolean,
) => ({
  connectExec: (): SocketLike => new LocalExecStream({ terminalGate }),
  ...(platform === 'darwin' || platform === 'win32'
    ? {
        connectCua: (): SocketLike =>
          new LocalCuaStream({
            gate,
            driver: () => {
              // Only macOS has grants to ask for, and only there does Desktop embed the driver.
              const embedded = platform === 'darwin' && Boolean(ask)

              if (embedded) ask?.()

              return cuaDriverConfig(bundleRoot, embedded, platform)
            },
          }),
      }
    : {}),
})
