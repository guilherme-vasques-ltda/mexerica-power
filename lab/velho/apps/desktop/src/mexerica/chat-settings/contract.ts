/** The first card version this app draws: the server shows before and after and runs the change. */
export const CHAT_SETTINGS_VERSION = 1

export type ChatSettingsCapabilities = { chatSettings: number }

export const NO_CHAT_SETTINGS: ChatSettingsCapabilities = { chatSettings: 0 }

/** What the server announces; anything else turns the card off. */
export function parseChatSettingsCapabilities(value: unknown): ChatSettingsCapabilities {
  const version = (value as { chatSettings?: unknown } | null)?.chatSettings

  return typeof version === 'number' && Number.isInteger(version) && version > 0
    ? { chatSettings: version }
    : NO_CHAT_SETTINGS
}

export function chatSettingsReady(capabilities: ChatSettingsCapabilities | undefined): boolean {
  return (capabilities?.chatSettings ?? 0) >= CHAT_SETTINGS_VERSION
}

/** The settings card a question asks for: the proposal the Bot made. */
export type ChatSettingsCard = { proposalId: string }

const ID = /^[0-9a-f]{24}$/u

/**
 * The card a decision asks to draw, read as the server writes it: a `preference` question with
 * `mexericaSettings`. Anything else, or a shape this app does not know, is a plain question.
 */
export function parseChatSettingsCard(input: unknown): ChatSettingsCard | null {
  if (!input || typeof input !== 'object') return null
  const { category, mexericaSettings: card } = input as Record<string, unknown>

  if (category !== 'preference' || !card || typeof card !== 'object' || Array.isArray(card))
    return null
  const { proposalId, ...rest } = card as { proposalId?: unknown }

  if (Object.keys(rest).length > 0) return null

  return typeof proposalId === 'string' && ID.test(proposalId) ? { proposalId } : null
}

export const PROPOSAL_STATUSES = [
  'open',
  'executing',
  'done',
  'failed',
  'refused',
  'expired',
] as const

export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number]

/** A proposal as the server shows it: every value written by the server, never by the Bot. */
export type SettingProposal = {
  id: string
  sessionId: string
  setting: string
  label: string
  target: string
  before: string
  after: string
  status: ProposalStatus
  expiresAt: string
}

/** A Bot's instructions are proposed whole, up to the server's own limit for them. */
const VALUE_MAX = 8000

const text = (value: unknown, max = 500) =>
  typeof value === 'string' && value.length <= max ? value : null

export function parseSettingProposal(value: unknown): SettingProposal {
  const body = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const fields = {
    id: text(body.id, 24),
    sessionId: text(body.sessionId, 200),
    setting: text(body.setting, 100),
    label: text(body.label, 200),
    target: text(body.target, 200),
    before: text(body.before, VALUE_MAX),
    after: text(body.after, VALUE_MAX),
    expiresAt: text(body.expiresAt, 40),
  }
  const status = PROPOSAL_STATUSES.find((entry) => entry === body.status)

  if (
    !status ||
    Object.values(fields).some((field) => field === null) ||
    !ID.test(fields.id!) ||
    Number.isNaN(Date.parse(fields.expiresAt!))
  )
    throw new Error('Invalid settings proposal')

  return { ...(fields as Omit<SettingProposal, 'status'>), status }
}

/** The card a decision answers: the conversation and the open request that asked it. */
export type ChatSettingsDecision = { sessionId: string; requestId: string }
