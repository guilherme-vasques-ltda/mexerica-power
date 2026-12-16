export {
  MAX_PROMPT_ARG_CHARS,
  parseExpandedPrompt,
  parseMcpPromptsResponse,
  validatePromptArgs,
} from './prompt-contract.ts'
export type {
  ExpandedMcpPrompt,
  McpPromptArgument,
  McpPromptDescriptor,
  McpPromptWarning,
  McpPromptsResponse,
} from './prompt-contract.ts'

export const MAX_ELICITATION_URL_CHARS = 2048

export type ElicitationOption = {
  value: string
  label: string
}

export type SanitizedFormField =
  | {
      key: string
      type: 'string'
      label: string
      description: string
      required: boolean
      format?: 'email' | 'uri' | 'date' | 'date-time'
      minLength?: number
      maxLength?: number
      options?: ElicitationOption[]
      defaultValue?: string
    }
  | {
      key: string
      type: 'number' | 'integer'
      label: string
      description: string
      required: boolean
      minimum?: number
      maximum?: number
      defaultValue?: number
    }
  | {
      key: string
      type: 'boolean'
      label: string
      description: string
      required: boolean
      defaultValue?: boolean
    }
  | {
      key: string
      type: 'array'
      label: string
      description: string
      required: boolean
      options: ElicitationOption[]
      minItems?: number
      maxItems?: number
      defaultValue?: string[]
    }

export type ElicitationCardView =
  | {
      id: string
      version: 1
      mode: 'form'
      serverId: string
      serverName: string
      toolName?: string
      message: string
      fields: SanitizedFormField[]
      revision: number
      createdAt: string
      expiresAt: string
    }
  | {
      id: string
      version: 1
      mode: 'url'
      serverId: string
      serverName: string
      toolName?: string
      message: string
      url: string
      host: string
      remoteElicitationId?: string
      revision: number
      createdAt: string
      expiresAt: string
    }

export type ElicitationDecisionPayload = {
  action: 'accept' | 'decline'
  content?: Record<string, unknown>
  revision?: number
}

export type ElicitationRespondResult = {
  ok: true
  id: string
  action: 'accept' | 'decline'
  status: string
}

const ID_RE = /^[A-Za-z0-9-]{1,64}$/u

export const elicitationIdOk = (id: unknown): id is string =>
  typeof id === 'string' && ID_RE.test(id)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isStr = (value: unknown): value is string => typeof value === 'string'

export function validateHttpsUrl(
  raw: unknown,
): { ok: true; url: string; host: string } | { ok: false } {
  if (!isStr(raw)) return { ok: false }
  const trimmed = raw.trim()

  if (!trimmed || trimmed.length > MAX_ELICITATION_URL_CHARS) return { ok: false }
  const parsed = URL.parse(trimmed)

  if (!parsed || parsed.protocol !== 'https:' || !parsed.hostname) return { ok: false }
  if (parsed.username || parsed.password) return { ok: false }

  return { ok: true, url: parsed.href, host: parsed.host }
}

function parseOptions(raw: unknown): ElicitationOption[] | null {
  if (!Array.isArray(raw)) return null
  const out: ElicitationOption[] = []

  for (const item of raw) {
    if (!isRecord(item) || !isStr(item.value) || !isStr(item.label)) return null
    out.push({ value: item.value, label: item.label })
  }

  return out
}

function parseField(raw: unknown): SanitizedFormField | null {
  if (!isRecord(raw) || !isStr(raw.key) || !isStr(raw.label) || typeof raw.required !== 'boolean') {
    return null
  }
  const description = isStr(raw.description) ? raw.description : ''

  if (raw.type === 'string') {
    const options = raw.options !== undefined ? parseOptions(raw.options) : undefined

    if (raw.options !== undefined && !options) return null

    return {
      key: raw.key,
      type: 'string',
      label: raw.label,
      description,
      required: raw.required,
      ...(isStr(raw.format)
        ? { format: raw.format as 'email' | 'uri' | 'date' | 'date-time' }
        : {}),
      ...(typeof raw.minLength === 'number' ? { minLength: raw.minLength } : {}),
      ...(typeof raw.maxLength === 'number' ? { maxLength: raw.maxLength } : {}),
      ...(options ? { options } : {}),
      ...(isStr(raw.defaultValue) ? { defaultValue: raw.defaultValue } : {}),
    }
  }
  if (raw.type === 'number' || raw.type === 'integer') {
    return {
      key: raw.key,
      type: raw.type,
      label: raw.label,
      description,
      required: raw.required,
      ...(typeof raw.minimum === 'number' ? { minimum: raw.minimum } : {}),
      ...(typeof raw.maximum === 'number' ? { maximum: raw.maximum } : {}),
      ...(typeof raw.defaultValue === 'number' ? { defaultValue: raw.defaultValue } : {}),
    }
  }
  if (raw.type === 'boolean') {
    return {
      key: raw.key,
      type: 'boolean',
      label: raw.label,
      description,
      required: raw.required,
      ...(typeof raw.defaultValue === 'boolean' ? { defaultValue: raw.defaultValue } : {}),
    }
  }
  if (raw.type === 'array') {
    const options = parseOptions(raw.options)

    if (!options) return null

    return {
      key: raw.key,
      type: 'array',
      label: raw.label,
      description,
      required: raw.required,
      options,
      ...(typeof raw.minItems === 'number' ? { minItems: raw.minItems } : {}),
      ...(typeof raw.maxItems === 'number' ? { maxItems: raw.maxItems } : {}),
      ...(Array.isArray(raw.defaultValue) ? { defaultValue: raw.defaultValue.filter(isStr) } : {}),
    }
  }

  return null
}

export function parseElicitationCard(value: unknown): ElicitationCardView | null {
  if (
    !isRecord(value) ||
    !elicitationIdOk(value.id) ||
    value.version !== 1 ||
    !isStr(value.serverId) ||
    !isStr(value.serverName) ||
    !isStr(value.message) ||
    typeof value.revision !== 'number' ||
    !isStr(value.createdAt) ||
    !isStr(value.expiresAt)
  ) {
    return null
  }
  const base = {
    id: value.id,
    version: 1 as const,
    serverId: value.serverId,
    serverName: value.serverName,
    ...(isStr(value.toolName) ? { toolName: value.toolName } : {}),
    message: value.message,
    revision: value.revision,
    createdAt: value.createdAt,
    expiresAt: value.expiresAt,
  }

  if (value.mode === 'form') {
    if (!Array.isArray(value.fields)) return null
    const fields: SanitizedFormField[] = []

    for (const f of value.fields) {
      const parsed = parseField(f)

      if (!parsed) return null
      fields.push(parsed)
    }

    return { ...base, mode: 'form', fields }
  }
  if (value.mode === 'url') {
    const checked = validateHttpsUrl(value.url)

    if (!checked.ok) return null

    return {
      ...base,
      mode: 'url',
      url: checked.url,
      host: isStr(value.host) && value.host ? value.host : checked.host,
      ...(isStr(value.remoteElicitationId)
        ? { remoteElicitationId: value.remoteElicitationId }
        : {}),
    }
  }

  return null
}

export function parseElicitationListResponse(value: unknown): ElicitationCardView[] | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.items)) return null
  const out: ElicitationCardView[] = []

  for (const item of value.items) {
    const card = parseElicitationCard(item)

    if (card) out.push(card)
  }

  return out
}
