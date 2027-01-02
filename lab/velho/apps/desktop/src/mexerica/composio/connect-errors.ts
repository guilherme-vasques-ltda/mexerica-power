const CONNECT_ERRORS = {
  connection_policy_changed: 'bots_changed',
  composio_identity_mismatch: 'other_account',
  access_denied: 'cancelled',
  composio_connection_limit: 'limit',
  composio_connection_pending_limit: 'pending_limit',
  composio_service_needs_setup: 'needs_setup',
  composio_connections_not_configured: 'not_configured',
  // The browser came back to an app that did not start this sign-in, or came back too late.
  composio_connection_not_found: 'expired',
  composio_request_failed: 'service',
} as const

const SETUP_REQUEST_ERRORS = {
  composio_setup_request_limit: 'limit',
  composio_setup_not_needed: 'not_needed',
  composio_setup_requests_disabled: 'unavailable',
} as const

export type SetupRequestError =
  (typeof SETUP_REQUEST_ERRORS)[keyof typeof SETUP_REQUEST_ERRORS] | 'failed'

export function setupRequestError(code: string | undefined): SetupRequestError {
  return code && Object.hasOwn(SETUP_REQUEST_ERRORS, code)
    ? SETUP_REQUEST_ERRORS[code as keyof typeof SETUP_REQUEST_ERRORS]
    : 'failed'
}

export type CatalogConnectError =
  (typeof CONNECT_ERRORS)[keyof typeof CONNECT_ERRORS] | 'server' | 'failed'

export function catalogConnectError(code: string | undefined): CatalogConnectError {
  return code && Object.hasOwn(CONNECT_ERRORS, code)
    ? CONNECT_ERRORS[code as keyof typeof CONNECT_ERRORS]
    : 'failed'
}
