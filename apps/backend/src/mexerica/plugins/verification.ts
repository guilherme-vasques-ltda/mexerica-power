// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { consumePairQuotaOrLocal } from '@/lib/local-quota'

import { Ambiguous, Mismatch, Rejected } from './adapter'

import type { Scope } from './contract'

/** Why a destination did not verify, by a stable code; never the service's own words. */
export function verificationError(error: unknown): AppError {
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
  if (error instanceof Rejected && (error.status === 401 || error.status === 403))
    return new AppError(
      422,
      'plugin_credential_rejected',
      'The service refused this token. Check that it is correct and still valid.',
    )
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
