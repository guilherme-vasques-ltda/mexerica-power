import type { AgentProvider } from '../../types/runtime.ts'

/** The AIs whose own rules for loading a skill we have read or tried. The others are not listed. */
const KNOWN: readonly AgentProvider[] = [
  'mexerica-engine',
  'claude-code',
  'codex',
  'opencode',
  'pi',
  'hermes',
]
/** Codex leaves out a skill whose name is longer. */
const CODEX_NAME = 64

/** Where a skill loads, among the AIs this person has. */
export function skillLoads(name: string, providers: readonly AgentProvider[]) {
  return KNOWN.filter((provider) => providers.includes(provider)).map((provider) => ({
    provider,
    loads: provider !== 'codex' || name.length <= CODEX_NAME,
  }))
}
