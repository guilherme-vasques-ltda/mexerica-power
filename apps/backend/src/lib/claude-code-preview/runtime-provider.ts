// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** Every agent a runtime can run; the identifier is also the image variant. */
export const OPENAB_PROVIDERS = [
  'claude-code',
  'codex',
  'grok',
  'antigravity',
  'opencode',
  'hermes',
  'dsh',
  'pi',
  'cursor',
  'codebuddy',
  'minimax',
  'custom',
] as const

// The embedded agent is addressable only on its owner's computer, never a team default or image.
export type OpenAbProvider = (typeof OPENAB_PROVIDERS)[number] | 'mexerica-engine'

/** The agents a runtime image is published for: Pi, Cursor, CodeBuddy, MiniMax and the custom agent run only on a computer. */
export const IMAGE_PROVIDERS = OPENAB_PROVIDERS.filter(
  (provider) => !['pi', 'cursor', 'codebuddy', 'minimax', 'custom'].includes(provider),
)

// `shim`: the agent speaks ACP itself and the image's ACP shim adds the Nuphos layer
// in front of it (apps/runtime/image/acp-shim.mjs) instead of a patched adapter.
const PROVIDERS: Record<OpenAbProvider, { label: string; errorPrefix: string; shim: boolean }> = {
  'claude-code': { label: 'Claude Code', errorPrefix: 'claude_code', shim: false },
  codex: { label: 'Codex', errorPrefix: 'codex', shim: false },
  grok: { label: 'Grok Build', errorPrefix: 'grok', shim: true },
  antigravity: {
    label: 'Antigravity',
    errorPrefix: 'antigravity',
    shim: true,
  },
  'mexerica-engine': {
    label: 'Mexerica Engine',
    errorPrefix: 'mexerica_engine',
    shim: true,
  },
  opencode: { label: 'OpenCode', errorPrefix: 'opencode', shim: true },
  hermes: { label: 'Hermes Agent', errorPrefix: 'hermes', shim: true },
  dsh: { label: 'DeepSeek Harness', errorPrefix: 'dsh', shim: true },
  pi: { label: 'Pi', errorPrefix: 'pi', shim: true },
  cursor: { label: 'Cursor', errorPrefix: 'cursor', shim: true },
  codebuddy: { label: 'CodeBuddy', errorPrefix: 'codebuddy', shim: true },
  minimax: { label: 'MiniMax Code', errorPrefix: 'minimax', shim: true },
  custom: { label: 'Custom ACP', errorPrefix: 'custom', shim: true },
}

export function isOpenAbProvider(value: unknown): value is OpenAbProvider {
  return typeof value === 'string' && Object.hasOwn(PROVIDERS, value)
}

/** Legacy records without a provider belong to Claude Code. */
export function runtimeProvider(value?: unknown): OpenAbProvider {
  return isOpenAbProvider(value) ? value : 'claude-code'
}

export function runtimeLabel(provider: OpenAbProvider): string {
  return PROVIDERS[provider].label
}

export function runsBehindAcpShim(provider: OpenAbProvider): boolean {
  return PROVIDERS[provider].shim
}

export function runtimeErrorPrefix(provider: OpenAbProvider): string {
  return PROVIDERS[provider].errorPrefix
}
