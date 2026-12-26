// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { availableRuntimeProgram } from '../../mexerica/cli-host-paths.ts'

import { CUA_PLUGIN_CACHE } from './agent-home.ts'
import { codexHome, failed } from './cua-host.ts'

import type { CuaToolResult, ServerConfig } from './cua-host.ts'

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
    // Outside the embedded mode the driver lists every tool by its own name only when told to.
    args: ['mcp', '--direct', embedded ? '--embedded' : '--legacy-mcp'],
    env: {
      ...(embedded ? { CUA_DRIVER_EMBEDDED: '1' } : {}),
      // The bundle pins its version, and nothing leaves this computer on the driver's behalf.
      CUA_DRIVER_RS_TELEMETRY_ENABLED: '0',
      CUA_DRIVER_RS_UPDATE_CHECK: '0',
      ...(platform === 'linux' && { CUA_DRIVER_WINDOW_CHANGE_TIMEOUT_MS: '150' }),
    },
    ...(platform === 'darwin'
      ? { releaseInputOnInterrupt: () => releaseMacInput(bundleRoot) }
      : {}),
  }
}

function releaseMacInput(bundleRoot: string): Promise<void> {
  const helper = availableRuntimeProgram(bundleRoot, 'cua-permission')

  if (!helper) return Promise.reject(new Error('The macOS input cleanup helper is unavailable.'))

  return new Promise((resolve, reject) => {
    execFile(helper, ['--release-input'], { timeout: 1_500, killSignal: 'SIGKILL' }, (error) =>
      error ? reject(new Error('Input cleanup failed', { cause: error })) : resolve(),
    )
  })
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
