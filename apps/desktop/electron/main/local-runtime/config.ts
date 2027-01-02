// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the brand switch adds its import */
import { createHmac } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { MEXERICA_ENGINE_ENABLED } from '../../../src/mexerica/availability.ts'
import { availableRuntimeProgram, runtimeOverridePath } from '../../mexerica/cli-host-paths.ts'

import { ownNodeEnv } from '../../mexerica/own-node.ts'

import { envValue } from './agent-cli-apps.ts'
import { claudeCodeScript } from './agent-cli-find.ts'
import { codexModeEnv } from './codex-mode.ts'
import { FILE_LOGIN_ENV, LOCAL_AGENT_PROVIDERS, shimEnv } from './providers.ts'
import { shellGuardEnv } from './shell-guard.ts'

import type { LocalAgentProvider } from './providers.ts'

export type LocalAgentAdapter = {
  /** The adapter's ACP entry point, run on Electron's own Node. */
  entry: string
  /** nuphos-runtime's stdio bridge to the Nuphos MCP endpoints. */
  bridge: string
  version: string
}

export type LocalRuntimeBundle = {
  root: string
  openab: string
  adapters: Partial<Record<LocalAgentProvider, LocalAgentAdapter>>
  openabCommit?: string
}

export type LocalRuntimeLaunch = {
  provider: LocalAgentProvider
  bundle: LocalRuntimeBundle
  adapter: LocalAgentAdapter
  /** The Electron binary; runs the adapter and the MCP bridge as Node. */
  nodeExecPath: string
  /** The user's own `claude` or `codex`. */
  cliPath: string
  /** A home of Nuphos's own that keeps only the user's login, so their personal config stays out. */
  agentHome: string
  workspace: string
  openabHome: string
  port: number
  authKey: string
  /** The user's own login environment, filtered to what a coding agent needs. */
  env: NodeJS.ProcessEnv
  /** A machine Nuphos made (a Box, a managed runtime's pod), never a person's computer. */
  ownsMachine?: boolean
  /** Mexerica: the computer's own CLI, which holds an Agent to its folder where several people share it. */
  confineCli?: string
  /** Mexerica (MEP-2839): the app's list of the folders picked for projects, and whose picks count. */
  projectFolders?: { file: string; owner: string }
  /** Mexerica (MEP-2978): the computer's own memory limit, which decides if one more conversation fits. */
  memoryLimitFile?: string
  /** A custom provider's key: in openab's environment, passed on by name, never in its config. */
  secretEnv?: Record<string, string>
}

const PROXY_ENV = ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY']
const AGENT_ENV_PASSTHROUGH = [
  'HOME',
  'PATH',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TERM',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  ...PROXY_ENV.flatMap((key) => [key, key.toLowerCase()]),
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'SystemRoot',
  'ComSpec',
  'PATHEXT',
  // Set by the host for an agent that keeps its own Antigravity sign-in (FILE_LOGIN_ENV).
  'AGY_CLI_FORCE_FILE_TOKEN_STORAGE',
  // A Linux Box with a desktop: the adapter adds each session a nuphos-desktop server on it.
  'NUPHOS_DESKTOP_SESSION',
  'NUPHOS_DESKTOP_POOL',
]
// Claude Code alone also learns where its host hands over the vault's token (vault-token.ts).
const CLAUDE_ENV = [...AGENT_ENV_PASSTHROUGH, 'NUPHOS_VAULT_SOCKET', 'NUPHOS_VAULT_KEY']

/** Must match `nuphos-runtime-start`. */
export function deriveControlKey(authKey: string): string {
  return createHmac('sha256', authKey).update('nuphos-runtime-control-v1').digest('hex')
}

type AgentCliLaunch = Pick<LocalRuntimeLaunch, 'provider' | 'cliPath' | 'agentHome' | 'env'>

/** Nuphos sessions run as the team's agent, never with the owner's personal config or connectors. */
function providerEnv(launch: AgentCliLaunch): Record<string, string> {
  if (launch.provider === 'codex')
    return { CODEX_PATH: launch.cliPath, CODEX_HOME: launch.agentHome }
  // Mexerica: every Antigravity, the computer's own included, keeps its token in its own home, apart
  // from the sign-in the terminal's `agy` keeps in the OS keyring.
  if (launch.provider === 'antigravity')
    return { ...shimEnv(launch.cliPath, launch.agentHome), ...FILE_LOGIN_ENV }
  if (launch.provider !== 'claude-code') return shimEnv(launch.cliPath, launch.agentHome)

  return {
    CLAUDE_CODE_EXECUTABLE: claudeCodeScript(launch.cliPath),
    CLAUDE_CONFIG_DIR: launch.agentHome,
    // On macOS reuse the terminal's Keychain entry (empty: the default one), not its settings.
    CLAUDE_SECURESTORAGE_CONFIG_DIR:
      process.platform === 'darwin'
        ? (launch.env.CLAUDE_SECURESTORAGE_CONFIG_DIR ?? launch.env.CLAUDE_CONFIG_DIR ?? '')
        : launch.agentHome,
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
  }
}

/** The same filtered login environment for status probes and the running adapter. */
export function agentCliEnv(launch: AgentCliLaunch): Record<string, string> {
  const passthrough = Object.fromEntries(
    (launch.provider === 'claude-code' ? CLAUDE_ENV : AGENT_ENV_PASSTHROUGH).flatMap((key) => {
      // A copied Windows environment keeps its own casing, such as Path.
      const value = envValue(launch.env, key)

      return value ? [[key, value]] : []
    }),
  )

  // Keep the Windows profile paths in the same home as the CLI's login.
  if (MEXERICA_ENGINE_ENABLED && (launch.provider === 'pi' || launch.provider === 'opencode')) {
    const { agentHome } = launch

    if (passthrough.USERPROFILE) passthrough.USERPROFILE = agentHome
    if (passthrough.APPDATA) passthrough.APPDATA = path.join(agentHome, 'AppData', 'Roaming')
    if (passthrough.LOCALAPPDATA)
      passthrough.LOCALAPPDATA = path.join(agentHome, 'AppData', 'Local')
  }

  return {
    ...passthrough,
    ...providerEnv(launch),
    ELECTRON_RUN_AS_NODE: '1',
  }
}

export function agentEnv(launch: LocalRuntimeLaunch): Record<string, string> {
  const backendProxyFile = envValue(launch.env, 'NUPHOS_BACKEND_PROXY_FILE')

  return {
    ...agentCliEnv(launch),
    MEXERICA_SESSION_HOMES_ROOT: sessionHomesRoot(launch.agentHome),
    ...codexModeEnv(launch.provider),
    MCP_TOOL_TIMEOUT: '1800000',
    MCP_TIMEOUT: '30000',
    NUPHOS_MCP_BRIDGE: launch.adapter.bridge,
    ...(backendProxyFile ? { NUPHOS_BACKEND_PROXY_FILE: backendProxyFile } : {}),
    NUPHOS_CUA_PERMISSION_CLIENT: runtimeOverridePath(launch.bundle.root, 'cua-permission'),
    NUPHOS_RUNTIME_WORKSPACE: launch.workspace,
    ...(launch.projectFolders
      ? {
          MEXERICA_PROJECT_FOLDERS_FILE: launch.projectFolders.file,
          MEXERICA_PROJECT_FOLDERS_OWNER: launch.projectFolders.owner,
        }
      : {}),
    // Mexerica: Pi relays Mexerica AI by itself everywhere; OpenCode only on a cloud computer, which
    // has no app to do it.
    ...(launch.provider === 'pi' || (launch.ownsMachine && launch.provider === 'opencode')
      ? { MEXERICA_AI_RELAY: '1' }
      : {}),
    // Mexerica: the shim reads the person's own OpenCode rules there, only to deny or ask.
    ...(launch.provider === 'opencode' ? ownerOpenCodeConfig(launch.env) : {}),
    ...openCodeShell(launch),
    ...(launch.ownsMachine && launch.confineCli ? { MEXERICA_CONFINE_CLI: launch.confineCli } : {}),
    ...shellGuardEnv(launch),
    ...ownNodeEnv(launch.nodeExecPath, envValue(launch.env, 'PATH')),
  }
}

/**
 * OpenCode's own shell, which asks before every command: on only where the service of a team's
 * computer says so, as `install-machine.sh` does. A person's computer never takes it from its
 * environment.
 */
function openCodeShell(launch: LocalRuntimeLaunch): Record<string, string> {
  return launch.ownsMachine &&
    launch.provider === 'opencode' &&
    envValue(launch.env, 'MEXERICA_OPENCODE_SHELL') === 'ask'
    ? { MEXERICA_OPENCODE_SHELL: 'ask' }
    : {}
}

/** Where OpenCode keeps this computer's own global configuration, on every system. */
function ownerOpenCodeConfig(env: NodeJS.ProcessEnv): Record<string, string> {
  const home = envValue(env, 'HOME') ?? envValue(env, 'USERPROFILE')
  const config = envValue(env, 'XDG_CONFIG_HOME') ?? (home && path.join(home, '.config'))

  return config ? { MEXERICA_OPENCODE_OWNER_CONFIG: path.join(config, 'opencode') } : {}
}

export function sessionHomesRoot(agentHome: string): string {
  return path.join(agentHome, '.mexerica', 'session-homes')
}

export function openabConfigToml(launch: LocalRuntimeLaunch): string {
  return [
    '[agent]',
    `command = ${JSON.stringify(launch.nodeExecPath)}`,
    `args = [${JSON.stringify(launch.adapter.entry)}]`,
    `working_dir = ${JSON.stringify(launch.workspace)}`,
    `inherit_env = ${JSON.stringify(Object.keys(launch.secretEnv ?? {}))}`,
    '',
    '[agent.env]',
    ...Object.entries(agentEnv(launch)).map(([key, value]) => `${key} = ${JSON.stringify(value)}`),
    '',
    `[pool]\nsession_ttl_hours = 1\n${launch.provider === 'cursor' ? 'prewarm = true\n' : ''}`, // idle agents (~250 MB each) exit after 1 h, not 4; Cursor keeps one warm (#5158)
  ].join('\n')
}

/**
 * The agent's own sign-in, run by openab when Nuphos asks (the same dialog as a cloud agent).
 * openab's child inherits openab's env, so this carries only the command and the provider's
 * config-dir variables, so the login lands in the runtime's own login. The command is a JSON
 * argv, so a path with a space (Node under fnm's `Application Support`) still signs in.
 */
export function agentLoginEnv(launch: LocalRuntimeLaunch): Record<string, string> {
  const name = launch.provider === 'claude-code' ? 'claude' : launch.provider
  const wrapper = availableRuntimeProgram(launch.bundle.root, `${name}-login.mjs`)

  if (!wrapper) return {}
  // openab's own HOME is isolated; a macOS login still needs the user's Keychain.
  const home = launch.env.HOME ?? ''

  if (process.platform === 'darwin' && !home) return {}
  const prefix =
    process.platform === 'darwin' ? ['/usr/bin/env', `HOME=${home}`, `USERPROFILE=${home}`] : []

  return {
    ...agentCliEnv(launch),
    ...(launch.provider === 'codex'
      ? { CODEX_EXECUTABLE: launch.cliPath, NUPHOS_CODEX_AUTH_DIRECTORY: launch.agentHome }
      : {}),
    OPENAB_RUNTIME_LOGIN_COMMAND: JSON.stringify([
      ...prefix,
      launch.nodeExecPath,
      wrapper,
      ...(launch.provider === 'codex' ? ['--install'] : []),
    ]),
  }
}

/** openab listens on loopback only; the backend reaches it through the desktop's tunnel. */
export function openabEnv(launch: LocalRuntimeLaunch): Record<string, string> {
  return {
    ...agentLoginEnv(launch),
    PATH: launch.env.PATH ?? process.env.PATH ?? '',
    ...(launch.env.USER ? { USER: launch.env.USER } : {}),
    ...(launch.env.SystemRoot ? { SystemRoot: launch.env.SystemRoot } : {}),
    // openab keeps its thread map under $HOME/.openab. The adapter starts with
    // the real HOME for agent login, then isolates each session's tool HOME.
    HOME: launch.openabHome,
    USERPROFILE: launch.openabHome,
    RUST_LOG: 'info',
    GATEWAY_LISTEN: `127.0.0.1:${String(launch.port)}`,
    GATEWAY_ALLOWED_USERS: 'acp_client',
    OPENAB_ACP_ENABLED: 'true',
    OPENAB_RUNTIME_TERMINAL_CWD: launch.workspace,
    OPENAB_RUNTIME_TERMINAL_HOME: launch.agentHome,
    OPENAB_ACP_MCP_SERVERS: 'true',
    OPENAB_ACP_STREAMING: 'true',
    OPENAB_ACP_AUTH_KEY: launch.authKey,
    OPENAB_ACP_CONTROL_KEY: deriveControlKey(launch.authKey),
    OPENAB_ADAPTER_VERSION: launch.adapter.version,
    OPENAB_RUNTIME_LABEL: 'Nuphos Desktop',
    ...(launch.memoryLimitFile ? { MEXERICA_MEMORY_LIMIT_FILE: launch.memoryLimitFile } : {}),
    ...(launch.bundle.openabCommit ? { OPENAB_BUILD_SHA: launch.bundle.openabCommit } : {}),
    ...runtimeJobs(launch),
    ...launch.secretEnv,
    MEXERICA_SESSION_HOMES_ROOT: sessionHomesRoot(launch.agentHome),
  }
}

/** Bundled jobs use argv arrays; session-homes-v2 takes a generation. */
function runtimeJobs(launch: LocalRuntimeLaunch): Record<string, string> {
  if (process.platform === 'win32') return {}
  const program = (file: string) => availableRuntimeProgram(launch.bundle.root, file)
  const homes = `MEXERICA_SESSION_HOMES_ROOT=${sessionHomesRoot(launch.agentHome)}`
  const attachments = program('attachment-job.mjs')
  const reclaim = program('session-home-reclaim-job.mjs')
  const panel = launch.ownsMachine ? program('panel-job.mjs') : undefined
  const launcher = ['/usr/bin/env', 'ELECTRON_RUN_AS_NODE=1']
  const node = launch.nodeExecPath
  const job = (env: string[], ...args: string[]) => [...launcher, ...env, node, ...args]
  const jobs = {
    ...(attachments ? { attachments: job([], attachments) } : {}),
    ...(reclaim
      ? { 'session-homes': job([homes], reclaim), 'session-homes-v2': job([homes], reclaim) }
      : {}),
    ...(panel ? { panel: job([homes], '--max-old-space-size=512', panel) } : {}),
  }

  if (Object.keys(jobs).length === 0) return {}

  return {
    OPENAB_RUNTIME_JOBS: JSON.stringify(jobs),
    // The dashboard panel execution budget, as in the runtime image.
    ...(panel ? { OPENAB_RUNTIME_JOB_MAX_TIMEOUT_MS: '300000' } : {}),
  }
}

type Manifest = {
  openab?: unknown
  openabCommit?: unknown
  adapters?: Record<string, { entry?: unknown; version?: unknown } | undefined>
}

export function bundleFromManifest(root: string, manifest: Manifest): LocalRuntimeBundle | null {
  if (typeof manifest.openab !== 'string') return null
  const adapters: LocalRuntimeBundle['adapters'] = {}

  for (const provider of LOCAL_AGENT_PROVIDERS) {
    const adapter = manifest.adapters?.[provider]

    if (typeof adapter?.entry !== 'string' || typeof adapter.version !== 'string') continue
    const dir = path.join(root, 'adapters', provider)

    adapters[provider] = {
      entry: runtimeOverridePath(dir, adapter.entry),
      bridge: runtimeOverridePath(dir, 'mcp-http-bridge.mjs'),
      version: adapter.version,
    }
  }

  return {
    root,
    openab: runtimeOverridePath(root, manifest.openab),
    adapters,
    ...(typeof manifest.openabCommit === 'string' ? { openabCommit: manifest.openabCommit } : {}),
  }
}

/** The bundle staged at `root`, less any adapter whose files are missing; null without openab. */
export function readBundle(root: string): LocalRuntimeBundle | null {
  try {
    const file = runtimeOverridePath(root, 'manifest.json')
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as Manifest
    const bundle = bundleFromManifest(root, manifest)

    if (!bundle || !existsSync(bundle.openab)) return null
    for (const provider of LOCAL_AGENT_PROVIDERS) {
      const adapter = bundle.adapters[provider]

      if (adapter && !existsSync(adapter.entry)) delete bundle.adapters[provider]
    }

    return bundle
  } catch {
    return null
  }
}
