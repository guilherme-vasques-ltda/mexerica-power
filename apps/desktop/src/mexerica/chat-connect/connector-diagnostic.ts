const categories = [
  'auth_expired',
  'forbidden',
  'rate_limited',
  'unreachable',
  'misconfigured',
  'policy_refusal',
  'outcome_unknown',
] as const

export type ConnectorDiagnostic = {
  provider: 'mcp' | 'mexerica_plugins'
  category: (typeof categories)[number]
  /** The app's answer was cut before its end. */
  incomplete?: true
  appName: string
  connectionId?: string
  httpStatus?: number
  probeAt: string
  retryable: boolean
  reconnectable: boolean
  shared: boolean
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string' && value.length < 12_000) {
    try {
      value = JSON.parse(value)
    } catch {
      return
    }
  }

  if (value && typeof value === 'object') return value as Record<string, unknown>
}

export function readConnectorDiagnostic(output: unknown): ConnectorDiagnostic | null {
  const outer = objectOf(output)
  const envelope = objectOf(outer?.result) ?? outer
  const items = envelope?.content
  const single = Array.isArray(items) && items.length === 1 ? objectOf(items[0]) : undefined
  const value =
    objectOf(envelope?.structuredContent) ??
    (single?.type === 'text' ? objectOf(single.text) : undefined) ??
    envelope
  const details = objectOf(objectOf(value?.error)?.details)
  const data = objectOf(value?.connectorDiagnostic ?? details?.connectorDiagnostic)

  if (data?.version !== 1) return null
  const { appName, provider, httpStatus, connectionId, probeAt, retryable, reconnectable } = data
  const shared = data.shared === true
  const category = categories.find((entry) => entry === data.category)

  if (
    !category ||
    (provider !== 'mcp' && provider !== 'mexerica_plugins') ||
    typeof appName !== 'string' ||
    !/^[\p{L}\p{N} ._+&()-]{1,100}$/u.test(appName) ||
    !appName.trim() ||
    typeof probeAt !== 'string' ||
    probeAt.length > 30 ||
    !Number.isFinite(Date.parse(probeAt))
  )
    return null

  return {
    category,
    ...(data.incomplete === true ? { incomplete: true as const } : {}),
    provider,
    appName,
    probeAt,
    shared,
    retryable: !shared && retryable === true,
    reconnectable: !shared && provider === 'mexerica_plugins' && reconnectable === true,
    ...(!shared && typeof connectionId === 'string' && /^[a-f0-9]{24}$/u.test(connectionId)
      ? { connectionId }
      : {}),
    ...(typeof httpStatus === 'number' &&
    Number.isInteger(httpStatus) &&
    httpStatus >= 300 &&
    httpStatus <= 599
      ? { httpStatus }
      : {}),
  }
}

export function isCatalogExecution(command: string | null) {
  return (
    command !== null &&
    /(?:^|\s)skills\/composio-catalog\/scripts\/catalog\.sh\s+\S+\s+execute(?:\s|$)/u.test(command)
  )
}
