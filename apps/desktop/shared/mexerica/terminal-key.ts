// The AI key the person already set up in this computer's terminal (MEP-1735). The server marks
// whose own request a prompt is; only this computer's app compares it with its own account.

export const OWN_REQUEST_META = 'ai.mexerica/ownRequest'

export type OwnRequest = { v: 1; owner: string }

export function isOwnRequest(value: unknown): value is OwnRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { v, owner } = value as Record<string, unknown>

  return v === 1 && typeof owner === 'string' && owner.length > 0 && owner.length <= 200
}

export const TERMINAL_KEY_AGENTS = ['claude-code', 'codex', 'pi'] as const

export type TerminalKeyAgent = (typeof TERMINAL_KEY_AGENTS)[number]

/** Where one agent's requests would go; the key itself never leaves the main process. */
export type TerminalKeyFound = { agent: TerminalKeyAgent; hosts: string[] }

/** `choice` is this account's answer on this computer; absent while it was never asked. */
export type TerminalKeyState = { found: TerminalKeyFound[]; choice?: 'allow' | 'deny' }

export type TerminalKeyWindowApi = {
  mexericaTerminalKeyGet: () => Promise<TerminalKeyState>
  mexericaTerminalKeySet: (allow: boolean) => Promise<TerminalKeyState>
}
