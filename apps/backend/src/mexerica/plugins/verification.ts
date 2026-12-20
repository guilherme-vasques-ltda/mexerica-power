// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { consumePairQuotaOrLocal } from '@/lib/local-quota'
import { toolResult } from '@/lib/mcp/protocol'

import {
  Ambiguous,
  Blocked,
  isCredentialRejected,
  isInsufficientScope,
  Mismatch,
  Rejected,
} from './adapter'

import type { Scope } from './contract'

const TEAM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/u

export type PluginReauthorizationGuidance = {
  reauthorizationRequired: true
  settingsPath: string
}

/** Safe in-app settings path for reauthorizing a plugin connection; never a provider OAuth URL. */
export function pluginReauthorizationPath(teamId?: string): string {
  return teamId && TEAM_ID_PATTERN.test(teamId) ? `/teams/${teamId}/plugins` : '/plugins'
}

export function pluginReauthorizationGuidance(teamId?: string): PluginReauthorizationGuidance {
  return {
    reauthorizationRequired: true,
    settingsPath: pluginReauthorizationPath(teamId),
  }
}

export function pluginReauthorizationError(scope?: Pick<Scope, 'teamId'>): AppError {
  return new AppError(
    422,
    'plugin_credential_rejected',
    'The service refused this token. Check that it is correct and still valid.',
    pluginReauthorizationGuidance(scope?.teamId),
  )
}

export function isPluginReauthorizationError(error: unknown): boolean {
  return (
    isCredentialRejected(error) ||
    (error instanceof AppError && error.code === 'plugin_credential_rejected')
  )
}

export function pluginPermissionError(): AppError {
  return new AppError(
    403,
    'plugin_permission_denied',
    'The service refused access due to insufficient permissions or scope.',
    { insufficientScope: true, reauthorizationRequired: false },
  )
}

export function isPluginPermissionError(error: unknown): boolean {
  return (
    isInsufficientScope(error) ||
    (error instanceof AppError && error.code === 'plugin_permission_denied')
  )
}

/**
 * Structured, sanitized tool error for rejected/revoked plugin credentials.
 * Directs the person to the app's team plugins settings path — never exposes
 * provider OAuth authorization URLs, headers, tokens or raw upstream bodies.
 */
export function pluginReauthorizationToolError(teamId?: string) {
  const guidance = pluginReauthorizationGuidance(teamId)

  return {
    ...toolResult({
      code: 'plugin_credential_rejected',
      reauthorizationRequired: guidance.reauthorizationRequired,
      settingsPath: guidance.settingsPath,
      message:
        'The plugin connection credential was rejected or revoked. Ask the person to reauthorize this connection in team plugin settings. Do not retry automatically.',
    }),
    isError: true,
  }
}

export function pluginPermissionToolError() {
  return {
    ...toolResult({
      code: 'plugin_permission_denied',
      insufficientScope: true,
      reauthorizationRequired: false,
      message:
        'The plugin connection lacks required permissions or scope for this action. Ask the person to check the connection permissions or scope. Do not retry automatically.',
    }),
    isError: true,
  }
}

/** Why a destination did not verify, by a stable code; never the service's own words. */
export function verificationError(error: unknown, scope?: Pick<Scope, 'teamId'>): AppError {
  if (error instanceof Ambiguous)
    return new AppError(
      422,
      'plugin_target_ambiguous',
      'More than one project matches this name or code. Use the project ID.',
    )
  if (error instanceof Mismatch)
    return new AppError(
      422,
      'plugin_target_mismatch',
      'The Captain does not belong to this project. Check the Captain ID.',
    )
  if (error instanceof Blocked)
    return new AppError(
      422,
      'plugin_endpoint_blocked',
      'This server cannot reach this address. Use a public https:// address: a service that only listens on your computer or inside a private network is out of reach.',
    )
  if (isCredentialRejected(error)) return pluginReauthorizationError(scope)
  if (isInsufficientScope(error)) return pluginPermissionError()
  if (error instanceof Rejected && error.status === 404)
    return new AppError(
      422,
      'plugin_target_not_found',
      'The service could not find this project with this token. Check the project ID or code.',
    )
  if (error instanceof Rejected && error.status === undefined)
    return new AppError(
      422,
      'plugin_target_invalid',
      'Some fields are not in the format this service expects. Check the project and the other fields.',
    )

  return new AppError(
    422,
    'plugin_verification',
    'Could not verify the service. Check the token, the project and the permissions.',
  )
}

/** Ten connect attempts a minute for a person in a team, and thirty for the person overall. */
export const connectQuota = (scope: Scope) =>
  consumePairQuotaOrLocal(
    { key: `plugins-connect:${scope.teamId}:${scope.userId}`, limit: 10, windowSeconds: 60 },
    { key: `plugins-connect:${scope.userId}`, limit: 30, windowSeconds: 60 },
  )

export const tooFast = () =>
  new AppError(
    429,
    'plugin_connect_rate_limited',
    'Too many attempts to connect a service. Wait a minute and try again.',
  )
