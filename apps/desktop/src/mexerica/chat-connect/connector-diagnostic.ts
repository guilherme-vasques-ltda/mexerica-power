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
  appName: string
  connectionId?: string
  httpStatus?: number
  probeAt: string
  retryable: boolean
  reconnectable: boolean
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
  const value = objectOf(outer?.structuredContent) ?? outer
  const details = objectOf(objectOf(value?.error)?.details)
  const data = objectOf(value?.connectorDiagnostic ?? details?.connectorDiagnostic)

  if (data?.version !== 1) return null
  const { appName, provider, httpStatus, connectionId, probeAt, retryable, reconnectable } = data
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
    provider,
    appName,
    probeAt,
    retryable: retryable === true,
    reconnectable: provider === 'mexerica_plugins' && reconnectable === true,
    ...(typeof connectionId === 'string' && /^[a-f0-9]{24}$/u.test(connectionId)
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

export function isConnectorCheck(toolName: string) {
  return /(?:^|[._])check_mcp_connection$/u.test(toolName)
}

export function isCatalogExecution(command: string | null) {
  return (
    command !== null &&
    /(?:^|\s)skills\/composio-catalog\/scripts\/catalog\.sh\s+\S+\s+execute(?:\s|$)/u.test(command)
  )
}
