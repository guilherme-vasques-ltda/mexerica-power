import { composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'

import { catalogAccountStatus } from './composio-connections'
import { isRestrictedCatalogToolkit } from './composio-project-tools'
import { upstreamStatusOf } from './composio-personal-key'
import { connectorDiagnostic } from './connector-diagnostics'
import { localizedErrorMessage, normalizeLanguage } from './error-copy'

import type { ComposioConnection, Request } from './composio-connections'
import type { ConnectionDenial } from './connection-policy'
import type { ConnectorFailureDiagnostic } from './connector-diagnostics'

const knownPolicyReasons = {
  not_granted: true,
  empty_selection: true,
  unclassified: true,
  effect_not_allowed: true,
  unverifiable: true,
} satisfies Record<ConnectionDenial, true>

function policyReason(error: unknown) {
  if (!(error instanceof AppError) || error.code !== 'connection_policy_denied') return undefined
  const reason = (error.details as { reason?: unknown } | undefined)?.reason

  return typeof reason === 'string' && Object.hasOwn(knownPolicyReasons, reason)
    ? reason
    : undefined
}

export const canProbeCatalog = (row: ComposioConnection) =>
  !row.migratedFrom &&
  !row.genericKey &&
  !row.projectCandidate &&
  row.space !== 'team' &&
  !isRestrictedCatalogToolkit(row.toolkit)

export function catalogDiagnostic(
  connection: ComposioConnection,
  options: Pick<ConnectorFailureDiagnostic, 'category'> | { httpStatus: number } | undefined,
  locale?: string,
) {
  return connectorDiagnostic({
    provider: 'mexerica_plugins',
    appName: connection.serviceName,
    connectionId: connection._id.toHexString(),
    ...(connection.space === 'team' ? { shared: true } : {}),
    locale,
    mayProbe: canProbeCatalog(connection),
    ...options,
  })
}

export function diagnosedCatalogError(
  error: unknown,
  connection: ComposioConnection,
  locale?: string,
) {
  const status = upstreamStatusOf(error)
  const http = typeof status === 'number' && status >= 300 && status < 600 ? status : undefined
  const code = error instanceof AppError ? error.code : null
  const category =
    code === 'composio_reconnect_required'
      ? 'auth_expired'
      : code === 'composio_outcome_unknown'
        ? 'outcome_unknown'
        : code === 'connection_policy_denied'
          ? 'policy_refusal'
          : http === 401 || http === 403
            ? 'misconfigured'
            : undefined

  if (
    !category &&
    !http &&
    code !== 'composio_request_failed' &&
    code !== 'composio_timeout' &&
    !(error instanceof DOMException && error.name === 'TimeoutError')
  )
    return error
  const mapped = {
    ...catalogDiagnostic(
      connection,
      category ? { category } : http ? { httpStatus: http } : undefined,
      locale,
    ),
    ...(http ? { httpStatus: http } : {}),
    ...(code === 'composio_timeout'
      ? { userMessage: localizedErrorMessage(code, '', normalizeLanguage(locale) ?? 'en') }
      : {}),
  }
  const reason = policyReason(error)

  return new AppError(
    error instanceof AppError ? error.status : 502,
    code ?? 'composio_request_failed',
    mapped.userMessage,
    {
      ...(http ? { upstreamStatus: http } : {}),
      ...(reason ? { reason } : {}),
      connectorDiagnostic: mapped,
    },
  )
}

export function catalogOutcomeUnknown(cause: unknown) {
  const upstreamStatus = upstreamStatusOf(cause)

  return new AppError(
    502,
    'composio_outcome_unknown',
    'The action may have run; check before running it again',
    upstreamStatus === undefined ? undefined : { upstreamStatus },
  )
}

const probeRequest: Request = (method, path, body) => composioRequest(method, path, body, 5000)

export async function probeCatalogAccount(
  row: ComposioConnection,
  locale: string,
  request = probeRequest,
) {
  try {
    const status = await catalogAccountStatus(request, row)

    if (status === 'ACTIVE') return { status: 'available' as const }
    const reconnectable = status === 'EXPIRED' || row.status === 'needs_reconnect'
    const connectorDiagnostic = catalogDiagnostic(
      row,
      { category: reconnectable ? 'auth_expired' : 'misconfigured' },
      locale,
    )

    return {
      status: 'unavailable' as const,
      ...(reconnectable ? { toolkit: row.toolkit } : {}),
      connectorDiagnostic: { ...connectorDiagnostic, reconnectable },
    }
  } catch (error) {
    const diagnosed = diagnosedCatalogError(error, row, locale)
    const output =
      diagnosed instanceof AppError
        ? (diagnosed.details as { connectorDiagnostic?: ConnectorFailureDiagnostic } | undefined)
            ?.connectorDiagnostic
        : undefined

    return {
      status: 'unavailable' as const,
      connectorDiagnostic: output ?? catalogDiagnostic(row, undefined, locale),
    }
  }
}
