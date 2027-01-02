import { AGENT_CAPABILITIES } from '../../../../packages/agent-capabilities/src/agent-capabilities.ts'

import type { CapabilityRow } from '../../../../packages/agent-capabilities/src/agent-capabilities.ts'

/**
 * The agents a computer can run itself, in the order its + menu offers them. The desktop
 * host reads the same list; team runtimes can run more (`AgentProvider`).
 */
export const LOCAL_AGENT_PROVIDERS = [
  'claude-code',
  'codex',
  'grok',
  'antigravity',
  'opencode',
  'dsh',
  'hermes',
  'pi',
  'cursor',
  'codebuddy',
  'minimax',
  'custom',
] as const

export type LocalAgentProvider = (typeof LOCAL_AGENT_PROVIDERS)[number]

/**
 * Each program by the name its maker gives it. Plain values rather than labels: the product's
 * brand rule must not rename a program a person installed (OpenCode stays OpenCode).
 */
export const PROGRAM_NAMES: Record<Exclude<LocalAgentProvider, 'custom'>, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  grok: 'Grok Build',
  antigravity: 'Antigravity',
  opencode: 'OpenCode',
  dsh: 'DeepSeek Harness',
  hermes: 'Hermes Agent',
  pi: 'Pi',
  cursor: 'Cursor',
  codebuddy: 'CodeBuddy',
  minimax: 'MiniMax Code',
}

const TABLE: Record<LocalAgentProvider, CapabilityRow> = AGENT_CAPABILITIES

/**
 * The agents that run as a local runtime on macOS and Linux only, so Windows neither offers nor
 * installs them.
 */
export const WINDOWS_UNSUPPORTED_LOCAL_AGENT_PROVIDERS: readonly LocalAgentProvider[] =
  LOCAL_AGENT_PROVIDERS.filter((provider) => TABLE[provider].windows === 'none')

/** This computer's custom ACP program: an absolute path, its arguments and its env. */
export type CustomAgentInput = { command: string; args: string[]; env: Record<string, string> }
