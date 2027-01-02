// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { mkdirSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'

import { modelBlock } from '../../../../runtime/image/hermes-session.mjs'
import { minimaxSignedIn } from '../../../../runtime/image/minimax-auth.mjs'
import { PROGRAM_NAMES } from '../../../src/api/local-agent-providers.ts'
import { brandText } from '../../../src/mexerica/brand.ts'

import type { LocalAgentProvider } from '../../../src/api/local-agent-providers.ts'

export {
  LOCAL_AGENT_PROVIDERS,
  WINDOWS_UNSUPPORTED_LOCAL_AGENT_PROVIDERS,
} from '../../../src/api/local-agent-providers.ts'
export type { LocalAgentProvider } from '../../../src/api/local-agent-providers.ts'

export const LOCAL_AGENT_NAMES: Record<LocalAgentProvider, string> = {
  ...PROGRAM_NAMES,
  custom: 'Custom ACP',
}

/**
 * Grok Build, Antigravity, OpenCode, DeepSeek Harness, Hermes Agent, Pi, Cursor, CodeBuddy and MiniMax Code run behind the image's
 * ACP shim, whose /home/node this home stands in for. openab runs their login wrapper under its own
 * HOME, so the shim and the wrapper are both told the CLI and the home.
 */
/**
 * Antigravity keeps its token in the OS keyring under a key with no home in it, so every home of
 * one OS user shares that sign-in: the computer's own Antigravity uses it as the terminal's `agy`
 * does. This makes the token a file in the agent's own home instead, for an added agent, which
 * signs in to an account of its own, and on a Box, whose reset deletes that file.
 */
export const FILE_LOGIN_ENV = { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1' }

export function shimEnv(cliPath: string, home: string): Record<string, string> {
  return { HOME: home, NUPHOS_AGENT_EXECUTABLE: cliPath, NUPHOS_AGENT_HOME: home }
}

/**
 * The HOME a native ACP agent runs with for Nuphos, as /home/node is in the
 * cloud runtime: it starts empty, so the owner's own login and config stay out,
 * and the agent's Sign in writes its credential here.
 */
export function prepareShimHome(provider: LocalAgentProvider, userDir: string): string | undefined {
  const home = path.join(userDir, `${provider}-home`)

  try {
    mkdirSync(home, { recursive: true, mode: 0o700 })

    return home
  } catch {
    return undefined
  }
}

/** The home an agent runs with for Nuphos, under the user's own directory. */
export const agentHomeName = (provider: LocalAgentProvider) =>
  provider === 'claude-code' ? 'claude-home' : `${provider}-home`

/** Grok Build, DeepSeek Harness, Hermes Agent, Pi, Cursor, CodeBuddy and MiniMax Code are asked for no status:
 *  their login is this file, as in the cloud runtime. */
export const LOGIN_FILE: Partial<Record<LocalAgentProvider, string>> = {
  grok: '.grok/auth.json',
  dsh: '.dsh/.credentials.yaml',
  hermes: '.hermes/auth.json',
  pi: '.pi/agent/auth.json',
  // Its file store (cursor-login.mjs): ~/.cursor on macOS, XDG's config directory elsewhere.
  cursor: process.platform === 'darwin' ? '.cursor/auth.json' : '.config/cursor/auth.json',
  // codebuddy-login.mjs: its data directory under the OS home.
  codebuddy: `${process.platform === 'darwin' ? 'Library/Application Support' : '.local/share'}/CodeBuddyExtension/Data/Public/auth/Tencent-Cloud.coding-copilot.info`,
  // minimax-login.mjs: the file `mcode login` finishes; it writes one earlier too, while authorizing, which homeLogin tells apart.
  minimax: '.minimax/auth/prod/en/mcode-public/auth-state.json',
}

/** Whether a Hermes config names a provider for its model; `auto` names none. It reads block-style
 *  YAML, which Hermes and Desktop write: this file is also built without a parser. */
export function namesHermesProvider(config: string): boolean {
  const block = modelBlock(config)
  const indent = /^([ \t]+)[^ \t#\r\n]/mu.exec(block)?.[1]
  const line = indent ? new RegExp(`^${indent}provider:(.*)$`, 'mu').exec(block)?.[1] : ''
  const value = (line ?? '').replaceAll(/#.*|["']/gu, '').trim()

  return !['', 'auto', 'null', '~'].includes(value)
}

/** Whether a Hermes login holds an OpenRouter credential, the one Hermes finds with no provider. */
export function hermesOpenRouter(auth: string): boolean {
  try {
    const login = JSON.parse(auth) as { credential_pool?: { openrouter?: unknown[] } }

    return Boolean(login.credential_pool?.openrouter?.length)
  } catch {
    return false
  }
}

/** Hermes keeps the chosen provider in its config, not with the login: without one, every turn
 *  fails with no model provider set. */
async function hermesSignedIn(agentHome: string): Promise<boolean> {
  const read = (file: string) =>
    readFile(path.join(agentHome, '.hermes', file), 'utf8').catch(() => '')
  const [auth, config] = await Promise.all([read('auth.json'), read('config.yaml')])

  return auth.length > 2 && (namesHermesProvider(config) || hermesOpenRouter(auth))
}

/** Whether the agent's home holds its login; undefined for an agent its CLI reports on. */
export async function homeLogin(
  provider: LocalAgentProvider,
  agentHome: string,
): Promise<boolean | undefined> {
  const file = LOGIN_FILE[provider]

  if (!file) return undefined
  const full = path.join(agentHome, file)

  // mcode writes its file while it waits for approval too: only its own state says it is a login.
  if (provider === 'minimax') return minimaxSignedIn(await readFile(full, 'utf8').catch(() => ''))
  if (provider === 'hermes') return hermesSignedIn(agentHome)
  const found = await stat(full).catch(() => null)

  return Boolean(found?.isFile() && found.size > 2)
}

/** An agent never serves Nuphos from the owner's own home, where their personal config lives. */
export const AGENT_HOME_UNAVAILABLE: Record<LocalAgentProvider, string> = {
  'claude-code': brandText(
    'Nuphos could not prepare a separate Claude Code home on this computer.',
  ),
  codex: 'Sign in to Codex on this computer with `codex login`, then check again.',
  grok: brandText('Nuphos could not prepare a separate Grok Build home on this computer.'),
  antigravity: brandText('Nuphos could not prepare a separate Antigravity home on this computer.'),
  opencode: brandText('Nuphos could not prepare a separate OpenCode home on this computer.'),
  dsh: brandText('Nuphos could not prepare a separate DeepSeek Harness home on this computer.'),
  hermes: brandText('Nuphos could not prepare a separate Hermes Agent home on this computer.'),
  pi: brandText('Nuphos could not prepare a separate Pi home on this computer.'),
  cursor: brandText('Nuphos could not prepare a separate Cursor home on this computer.'),
  codebuddy: brandText('Nuphos could not prepare a separate CodeBuddy home on this computer.'),
  minimax: brandText('Nuphos could not prepare a separate MiniMax Code home on this computer.'),
  custom: brandText(
    'Nuphos could not prepare a separate home for the custom agent on this computer.',
  ),
}

export const INSTALL_HINT: Record<LocalAgentProvider, string> = {
  'claude-code': 'Install Claude Code on this computer to run it as a local runtime.',
  codex: 'Install Codex on this computer to run it as a local runtime.',
  grok: 'Install Grok Build on this computer to run it as a local runtime.',
  antigravity:
    'Install Antigravity CLI 1.5.0 or newer on this computer to run it as a local runtime.',
  opencode: 'Install OpenCode on this computer to run it as a local runtime.',
  dsh: 'Install DeepSeek Harness with `npm install -g @deepseek-ai/dsh@latest` (Node.js 24.9 or newer) to run it as a local runtime.',
  hermes:
    'Install Hermes Agent with its one-line installer from hermes-agent.nousresearch.com, which sets up Python and uv itself, to run it as a local runtime.',
  pi: 'Install Pi with `npm install -g @earendil-works/pi-coding-agent` (Node.js 22.19 or newer) to run it as a local runtime.',
  cursor:
    'Install the Cursor CLI with `curl https://cursor.com/install -fsS | bash` to run it as a local runtime.',
  codebuddy:
    'Install CodeBuddy Code with `npm install -g @tencent-ai/codebuddy-code` to run it as a local runtime.',
  minimax:
    'Install MiniMax Code with `npm install -g @minimax-ai/code` (Node.js 22.19 to 22.x, or 24 and newer) to run it as a local runtime.',
  custom: "Choose Custom ACP in the + menu on this computer's tile to set its command.",
}
